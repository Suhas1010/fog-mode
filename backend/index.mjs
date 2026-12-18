import { evaluate, InputError } from './engine.mjs';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';

const localConfig = process.env.AWS_SAM_LOCAL === 'true' && process.env.DYNAMODB_ENDPOINT
  ? {endpoint:process.env.DYNAMODB_ENDPOINT, region:'us-east-1', credentials:{accessKeyId:'local', secretAccessKey:'local'}}
  : {};
const db = DynamoDBDocumentClient.from(new DynamoDBClient(localConfig));
const response = (statusCode, data) => ({statusCode, headers:{'content-type':'application/json'}, body:JSON.stringify(data)});

export async function handler(event) {
  let input;
  try { input = JSON.parse(event.body); } catch { return response(400, {error:'Expected a JSON request body.'}); }
  let fixture;
  try {
    const result = await db.send(new GetCommand({TableName:process.env.TABLE_NAME, Key:{id:'WINTER_DEMO'}}));
    fixture = result.Item;
    if (!fixture) throw new Error('Fixture missing');
  } catch (error) {
    console.error('Timetable read failed', error);
    return response(503, {error:'The timetable is temporarily unavailable.'});
  }
  try { return response(200, evaluate(fixture, input)); }
  catch (error) {
    if (error instanceof InputError) return response(400, {error:error.message});
    console.error('Evaluation failed', error);
    return response(503, {error:'The timetable could not be evaluated.'});
  }
}
