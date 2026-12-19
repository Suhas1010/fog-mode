# Fog Mode

Fog Mode helps railway passengers in India answer two everyday questions. When will my train reach my station, and what can I do if a delay threatens my next train?

[Open the Fog Mode staging app](https://demo.djrdxmb87nyao.amplifyapp.com/)

## Why we built Fog Mode

Winter fog regularly disrupts train services in northern India. For passengers who need to change trains, a delay can mean missing an onward service, waiting hours at a station or having to find another route on short notice.

Imagine that your first train was expected to arrive at 5:40 pm and your next train departs at 6 pm. With a 12-minute walk between platforms, you initially have eight minutes to spare. A delay of 13 minutes puts that connection at risk. Fog Mode estimates your remaining transfer time, checks for alternative trains and can identify an earlier station where changing trains could get you to your destination sooner.

Travel Guardian uses current observations from RailRadar to monitor a saved connection and can send mobile alerts as the outlook changes. Passengers can use this information to decide whether to stay on their train, prepare for the transfer or check another route. Fog Mode also offers direct train search for passengers whose journeys do not involve a change.

## How to use Fog Mode

Open the app and select **Find trains · Sign in** with your email address. Choose a direct train search if you only need one train, or protect a connecting journey if your trip involves two trains. To explore a simulated example before signing in, select **Try the demo**.

### Find a direct train

1. Under **Plan your journey**, choose **Direct train**.
2. Type your departure city or station name in **From** and your destination in **To**, then choose the matching suggestions. You can also select one of the four winter corridor presets.
3. Pick the date you plan to board and select **Find direct trains**. Keep the nearby-stations option enabled to include other stations in those cities.
4. Choose **View train status** to see the service's observed status, stations, scheduled times, latest estimates and known platforms. Use **View cancellation details** if a service is marked cancelled. Use **Refresh** to check again.

### Protect a connecting journey

1. Under **Plan your journey**, choose **Connecting journey** and select your incoming and onward services by train name or number.
2. Enter the dates when each train started at its first station, which can differ from your boarding date for overnight services. Select your interchange and final destination by station name.
3. Set the walking minutes you need between trains and select **Find recovery options**. Compare the connection outlook and recovery trains by arrival time or transfer buffer. If an earlier change is suggested, review the train and ticket information before deciding where to alight.
4. Select **Protect this journey** to save the watch. Enable notifications on your phone to receive changes to the connection outlook.

The winter replay is available without signing in. The private notification rehearsal in Travel Guardian demonstrates a fog-risk alert and a recovery alert with fictional timing, so you can try the alert flow even when no train is delayed.

RailRadar provides observed and scheduled service information. The app shows when information is stale or unavailable. Alternative train seat availability and ticket validity need to be confirmed separately.

## Winter fog corridors to explore

Historical reports document recurring winter rail disruption across northern India. These corridors are useful examples for exploring live services and seeing how Fog Mode helps evaluate onward connections.

| Corridor | Evidence from previous winter disruption |
| --- | --- |
| New Delhi → Patna | Fog led to substantial delays on the main line through Kanpur and Deen Dayal Upadhyaya Junction. [Times of India](https://timesofindia.indiatimes.com/city/patna/dense-fog-throws-rail-services-off-track-on-delhi-patna-route/articleshow/126077099.cms) |
| New Delhi → Lucknow | Delhi-bound Tejas services from Lucknow were among the affected trains during heavy fog. [Times of India](https://timesofindia.indiatimes.com/city/delhi/dense-fog-in-city-sends-train-travel-haywire/amp_articleshow/126063187.cms) |
| Prayagraj → New Delhi | Fog caused substantial departure delays for the Delhi-bound Prayagraj Express. [Hindustan Times](https://www.hindustantimes.com/cities/lucknow-news/dense-fog-hits-rail-traffic-prayagraj-pax-face-long-delays-101765910808533.html) |
| Ajmer → Amritsar | North Western Railway announced seasonal cancellations for both directions of the Ajmer–Amritsar service. [Times of India](https://timesofindia.indiatimes.com/city/jaipur/winter-fog-disrupts-rail-travel-cancellations-impact-golden-temple-pilgrims-kolkata-passengers/articleshow/135031451.cms?frm=save_for_later_amp) |

Current train observations and published service schedules come from RailRadar. Historical reports establish the context for the project. A live train delay can occur for many reasons and the app does not determine whether fog caused a particular disruption.

## Install Fog Mode on Android and test mobile alerts

Fog Mode is an installable progressive web app (PWA). It runs through the browser and can be opened from your phone's home screen like a mobile app.

1. On Android, open Chrome and visit the [Fog Mode staging app](https://demo.djrdxmb87nyao.amplifyapp.com/).
2. Tap the three-dot menu next to the address bar.
3. Choose **Install and create shortcut**, then **Install**. Depending on the Chrome version, the command may appear as **Install app** or **Add to Home screen**.
4. Follow the prompts and open Fog Mode from your phone's home screen.
5. Sign in and open **Connecting journey**. Save a live journey or choose **Create private notification rehearsal**.
6. Choose **Enable mobile notifications** and tap **Allow** when Chrome requests permission.
7. Select **Send test alert**. Check the notification shade, including after switching away from the app.
8. For the private rehearsal, select **Simulate fog risk**, then **Simulate recovery**. The alert history shows these simulated changes.

[Official Google Chrome installation instructions](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en-001)

On iOS 16.4 or later, open the site in Safari, select the Share menu and **Add to Home Screen**. Open the installed web app before enabling notifications and running the same test.

Live journey checks run in the background every five minutes. Alert delivery depends on the phone's Web Push support, permission, network connectivity and operating system. Pause or remove a watch, or disable its notifications, at any time.

## Developer setup

### Run locally

Install Node.js 22 LTS. From the project folder in PowerShell, run the following commands.

```powershell
npm.cmd ci
npm.cmd --prefix backend ci
npm.cmd test
npm.cmd run dev
```

Open the address printed by Vite. The browser replay requires no credentials. `npm.cmd run build` type-checks the frontend and builds the static site. `npm.cmd run build:backend` compiles the TypeScript Lambda sources to `backend/dist`.

### Replay scenarios

- On time — 17:40 ETA, 18:00 departure and 12-minute walk leave eight minutes.
- Fog delay — the new 17:53 ETA leaves the passenger five minutes short. FM203 at 18:03 is too early and FM304 at 19:10 is the earliest feasible later option.
- Stale update — the last report is 16 minutes old. The backup remains provisional.
- Recovery — the incoming arrival improves and the onward departure moves later.
- Next-day backup — the connection is confirmed departed and the alternative crosses midnight.

Replay scenarios have independent clocks and use fictional train observations. Live journeys use provider estimates and may include unknown, outdated or unavailable observations. Alternative services are advisory and their seat availability is not verified.

### Run the AWS SAM integration locally

Install [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) and Docker Desktop. Start Docker Desktop and run these commands from the repository root.

```powershell
npm.cmd run build:backend
docker compose -f infrastructure/compose.yaml up -d
npx.cmd tsx backend/seed-local.ts
cd infrastructure
sam validate --lint --region ap-southeast-2
sam build
sam local start-api --docker-network fog-mode-local --env-vars local-env.json --region ap-southeast-2 --parameter-overrides RailRadarSecret=arn:aws:secretsmanager:ap-southeast-2:000000000000:secret:local-replay PushSecret=arn:aws:secretsmanager:ap-southeast-2:000000000000:secret:local-push
```

If SAM is installed in this project’s `.sam-venv` on Windows, use `..\.sam-venv\Scripts\sam.exe` in place of `sam` from `infrastructure`. The local DynamoDB seed creates both the fictional timetable and a watch table with the same secondary index as the hosted stack. The command passes placeholder secret ARNs to satisfy the template parameters during replay.

In a separate terminal, from the repository root, run these commands.

```powershell
npm.cmd run dev:sam
npx.cmd tsx infrastructure/smoke-local.ts
```

Run the smoke test in a separate terminal once SAM’s HTTP server is listening. The Vite application sends replay requests to SAM, which invokes the evaluator Lambda and reads the timetable from DynamoDB Local. The HTTP smoke test checks all five expected responses including the five-minute shortfall and FM304 backup. The local replay needs no AWS account. The live service requires configured RailRadar credentials, Web Push keys and the hosted Cognito sign-in flow.

Stop the servers with Ctrl+C and run `docker compose -f infrastructure/compose.yaml down` from the repository root when finished.

## AWS architecture

| Service | Responsibility |
| --- | --- |
| Amplify Hosting | TypeScript/React progressive web app over HTTPS |
| Cognito user pool | Email sign-in using an OAuth authorization code with PKCE |
| API Gateway HTTP API | Public `/evaluate` and JWT-protected live journey and watch endpoints |
| Lambda | Replay evaluation, station and train search, live rescue, station board, reliability and watch operations |
| DynamoDB | Demo timetable and private, expiring journey watches indexed by next check time |
| EventBridge Scheduler | Invokes the monitor Lambda every five minutes to check due live journeys |
| Secrets Manager | RailRadar API credentials and Web Push VAPID settings |
| Web Push | Opt-in mobile and desktop browser notifications |

Private watches are keyed by the authenticated Cognito user. Lambda access is scoped to the specific tables, due index, and existing secrets. The public replay Lambda can read only the `WINTER_DEMO` fixture. The scheduled monitor queries the due-watch index instead of scanning the watch table.

Name-based search runs in the existing authenticated Guardian Lambda and uses the existing RailRadar API credential. It needs no additional AWS service or infrastructure resource.

The search API accepts authenticated POST requests at the following endpoints.

| Endpoint | Request body |
| --- | --- |
| `/live/stations` | `{ "q": "New Delhi" }` |
| `/live/trains` | `{ "q": "Tejas" }` |
| `/live/search` | `{ "origin": "NDLS", "destination": "PNBE", "date": "YYYY-MM-DD" }` with optional `byCity` |
| `/live/train` | `{ "number": "12309", "date": "YYYY-MM-DD" }` with optional `origin` and `destination` |

Use the boarding date for route search and the returned service origin date for a specific train status request. This distinction supports trains that began their journey on a previous calendar day.

## Deploy to AWS

Use an authorized AWS CLI profile and create two Secrets Manager secrets in your deployment region before deploying. The RailRadar secret contains the raw API key and the Web Push secret contains the VAPID configuration JSON with `subject`, `publicKey` and `privateKey`. Supply their ARNs as CloudFormation parameters. The actual values are retrieved server-side by Lambda.

From the repository root, build the TypeScript backend and SAM project.

```powershell
npm.cmd ci
npm.cmd --prefix backend ci
npm.cmd run build:backend
cd infrastructure
sam validate --lint --region ap-southeast-2
sam build
sam deploy --guided --region ap-southeast-2 --parameter-overrides SiteOrigin=https://demo.djrdxmb87nyao.amplifyapp.com RailRadarSecret=YOUR_RAILRADAR_SECRET_ARN PushSecret=YOUR_PUSH_SECRET_ARN
```

Choose `fog-mode-staging` as the stack name. Review the change set before deployment. To seed the hosted replay, use the `TableName` output of the stack. From the repository root in PowerShell 7:

```powershell
npx.cmd tsx infrastructure/fixture-item.ts | Set-Content -Encoding utf8NoBOM infrastructure/fixture-item.json
aws dynamodb put-item --table-name YOUR_TABLE_NAME --item file://infrastructure/fixture-item.json --region ap-southeast-2
```

Use the stack’s `ApiUrl`, `CognitoDomain` and `CognitoClientId` outputs to configure `.env.local` before building the static frontend.

```dotenv
VITE_API_URL=YOUR_API_URL
VITE_COGNITO_DOMAIN=YOUR_COGNITO_DOMAIN
VITE_COGNITO_CLIENT_ID=YOUR_COGNITO_CLIENT_ID
```

Build using `npm.cmd run build` and publish the contents of `dist/` to Amplify Hosting. The staging site uses `https://demo.djrdxmb87nyao.amplifyapp.com`. Deployments to other origins must update the SAM `SiteOrigin` parameter to match the frontend URL exactly. API keys and private VAPID keys belong in Secrets Manager and must never be included in frontend builds.

## Staging verification

The hackathon staging app is available at [Fog Mode](https://demo.djrdxmb87nyao.amplifyapp.com/). The AWS stack and Amplify production deployment completed successfully. The app, manifest, service worker and mobile icon returned HTTP 200. The deployed Lambda successfully retrieved a RailRadar station board, evaluated a live connection, returned historical reliability samples, and created a simulated risk alert in a private notification rehearsal. The expanded journey search returned 14 route matches for Delhi to Patna on December 18, 2026, including scheduled, departed, cancelled and non-running services. Live status checks verified both a completed train with a route and a cancelled train with no available route updates. The redesigned landing page was inspected at desktop and mobile viewport sizes. Physical-device push delivery requires the mobile test above.

Staging is running on an active AWS Free account plan. AWS automatically expires the Free plan after six months or when its credits run out. Keep the account on the Free plan and monitor the remaining credits in the AWS Billing and Cost Management console. See [AWS Free plan details](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html).
