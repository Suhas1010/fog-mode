import { istDate } from './railradar.js';

type Level = 'low' | 'elevated' | 'high' | 'unknown';
type RunStop = {
  code: string; name: string; sequence: number; status?: string; departed?: boolean;
  lat?: number | null; lng?: number | null; arrival?: string | null; departure?: string | null;
  scheduledArrival?: string | null; scheduledDeparture?: string | null;
};
type Run = { currentSequence?: number | null; observedAt?: string | null; cancelled?: boolean; stops: RunStop[] };
type Sample = {leg:'incoming'|'onward';station:string;name:string;lat:number;lng:number;passageTime:string;timeBasis:'provider-estimate'|'scheduled'};
type ForecastPoint = Omit<Sample,'lat'|'lng'|'leg'> & {
  forecastTime:string; visibilityMeters:number|null; weatherCode:number|null; fogForecast:boolean;
  temperatureC:number|null; humidityPercent:number|null; windKmh:number|null; level:Level;
};
type Leg = {leg:'incoming'|'onward';level:Level;points:ForecastPoint[];sampleCount:number};
export type FogRisk = {source:'Open-Meteo';assessedAt:string;status:'available'|'partial'|'unavailable';level:Level;legs:Leg[];note:string};

const NOTE = 'Forecast risk uses sampled station areas near the expected passage hour. Actual train delay comes from RailRadar. The weather model cannot establish the cause or additional minutes of a train delay. Conditions between sampled stations can differ.';
const HOUR = 3_600_000;
const SCORING:Record<Level,number> = {unknown:-1,low:0,elevated:1,high:2};
const forecastCache = new Map<string,{at:number;data:unknown[]}>();

function maximumRisk(levels:Level[]):Level {
  return levels.reduce((highest,level)=>SCORING[level]>SCORING[highest]?level:highest,'unknown');
}

export function classifyFogRisk(visibility:number|null, code:number|null):Level {
  const validVisibility = typeof visibility==='number' && Number.isFinite(visibility) && visibility>=0;
  if (validVisibility && visibility<200) return 'high';
  if ([45,48].includes(code) || (validVisibility && visibility<1000)) return 'elevated';
  return validVisibility?'low':'unknown';
}

function coordinate(value:unknown, min:number,max:number):value is number {
  return typeof value==='number' && Number.isFinite(value) && value>=min && value<=max;
}

export function sampleRoute(run:Run, leg:Sample['leg'], endCode:string, now:string):Sample[] {
  if (!run || run.cancelled || !Array.isArray(run.stops)) return [];
  const nowMs=Date.parse(now);
  const age=nowMs-Date.parse(run.observedAt??'');
  const fresh=Number.isFinite(age)&&age>=0&&age<=15*60_000;
  const end=run.stops.find(stop=>stop.code===endCode);
  if(!end || !Number.isFinite(nowMs)) return [];
  const eligible=run.stops.flatMap(stop=>{
    if(stop.sequence>end.sequence || (run.currentSequence!=null&&stop.sequence<run.currentSequence)||stop.departed||stop.status==='departed'||!coordinate(stop.lat,-90,90)||!coordinate(stop.lng,-180,180)) return [];
    const estimate=fresh?(stop.arrival??stop.departure):null;
    const schedule=stop.scheduledArrival??stop.scheduledDeparture;
    const when=estimate&&Number.isFinite(Date.parse(estimate))?estimate:schedule;
    if (!when || !Number.isFinite(Date.parse(when)) || Date.parse(when)<nowMs-5*60_000 || Date.parse(when)>nowMs+6*24*HOUR) return [];
    return [{leg,station:stop.code,name:stop.name,lat:stop.lat,lng:stop.lng,passageTime:when,timeBasis:(when===estimate?'provider-estimate':'scheduled') as Sample['timeBasis']}];
  });
  if(eligible.length<=3) return eligible;
  return [eligible[0],eligible[Math.floor((eligible.length-1)/2)],eligible[eligible.length-1]];
}

function numeric(value:unknown):number|null {
  return typeof value==='number'&&Number.isFinite(value)?value:null;
}

export function forecastPoint(sample:Sample, forecast:any):ForecastPoint|null {
  const hourly=forecast?.hourly;
  if(!Array.isArray(hourly?.time)||!hourly.time.length) return null;
  const expected=Date.parse(sample.passageTime);
  const candidates=hourly.time.map((time:string,index:number)=>({time,index,difference:Math.abs(Date.parse(`${time}:00+05:30`)-expected)})).filter(item=>Number.isFinite(item.difference)&&item.difference<=HOUR).sort((a,b)=>a.difference-b.difference);
  const closest=candidates[0];
  if(!closest) return null;
  const i=closest.index;
  const visibility=numeric(hourly.visibility?.[i]), weatherCode=numeric(hourly.weather_code?.[i]);
  const level=classifyFogRisk(visibility,weatherCode);
  if(level==='unknown') return null;
  return {station:sample.station,name:sample.name,passageTime:sample.passageTime,timeBasis:sample.timeBasis,forecastTime:`${closest.time}:00+05:30`,visibilityMeters:visibility,weatherCode,fogForecast:[45,48].includes(weatherCode),temperatureC:numeric(hourly.temperature_2m?.[i]),humidityPercent:numeric(hourly.relative_humidity_2m?.[i]),windKmh:numeric(hourly.wind_speed_10m?.[i]),level};
}

export async function assessConnectionFog(incoming:Run,onward:Run,request:{interchange:string;destination:string},now:string,fetcher=fetch):Promise<FogRisk> {
  const emptyLegs:Leg[]=[{leg:'incoming',level:'unknown',points:[],sampleCount:0},{leg:'onward',level:'unknown',points:[],sampleCount:0}];
  const unavailable:FogRisk={source:'Open-Meteo',assessedAt:now,status:'unavailable',level:'unknown',legs:emptyLegs,note:NOTE};
  const samples=[...sampleRoute(incoming,'incoming',request.interchange,now),...sampleRoute(onward,'onward',request.destination,now)];
  if(!samples.length) return unavailable;

  const dates=samples.map(sample=>istDate(sample.passageTime)).sort();
  const params=new URLSearchParams({latitude:samples.map(sample=>sample.lat).join(','),longitude:samples.map(sample=>sample.lng).join(','),hourly:'visibility,weather_code,temperature_2m,relative_humidity_2m,wind_speed_10m',timezone:'Asia/Kolkata',start_date:dates[0],end_date:dates[dates.length-1]});
  const key=params.toString();
  try {
    let forecasts=forecastCache.get(key)?.data;
    if(!forecasts||Date.now()-(forecastCache.get(key)?.at??0)>=30*60_000) {
      const response=await fetcher(`https://api.open-meteo.com/v1/forecast?${params}`,{signal:AbortSignal.timeout(5500)});
      if(!response.ok) return unavailable;
      const raw=await response.json();
      forecasts=Array.isArray(raw)?raw:[raw];
      forecastCache.set(key,{at:Date.now(),data:forecasts});
      if(forecastCache.size>60) forecastCache.delete(forecastCache.keys().next().value);
    }
    const legs=emptyLegs.map(leg=>{
      const points=samples.flatMap((sample,index)=>{
        if(sample.leg!==leg.leg) return [];
        const point=forecastPoint(sample,forecasts[index]);
        return point?[point]:[];
      });
      return {...leg,points,sampleCount:points.length,level:maximumRisk(points.map(point=>point.level))};
    });
    const total=legs.reduce((count,leg)=>count+leg.sampleCount,0);
    if(!total) return unavailable;
    return {...unavailable,status:total===samples.length&&legs.every(leg=>leg.sampleCount>0)?'available':'partial',legs,level:maximumRisk(legs.map(leg=>leg.level))};
  } catch {return unavailable;}
}
