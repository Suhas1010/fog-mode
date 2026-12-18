# Fog Mode

Fog Mode helps rail passengers protect their connection in uncertain travel conditions. Travel Guardian estimates transfer feasibility from RailRadar observations, finds alternative trains, and monitors a saved journey in the background. A progressive web app can deliver Web Push alerts to a passenger’s phone when a connection changes. A separate winter replay demonstrates the decision engine using a fictional timetable.

## Run locally

Install Node.js 22 LTS. From the project folder in PowerShell, run the following commands.

```powershell
npm.cmd ci
npm.cmd --prefix backend ci
npm.cmd test
npm.cmd run dev
```

Open the address printed by Vite. The browser replay requires no credentials. `npm.cmd run build` type-checks the frontend and builds the static site. `npm.cmd run build:backend` compiles the TypeScript Lambda sources to `backend/dist`.

## Replay

- On time — 17:40 ETA, 18:00 departure and 12-minute walk leave eight minutes.
- Fog delay — the new 17:53 ETA leaves the passenger five minutes short. FM203 at 18:03 is too early and FM304 at 19:10 is the earliest feasible later option.
- Stale update — the last report is 16 minutes old. The backup remains provisional.
- Recovery — the incoming arrival improves and the onward departure moves later.
- Next-day backup — the connection is confirmed departed and the alternative crosses midnight.

Replay scenarios have independent clocks and use fictional train observations. Live journeys use provider estimates and may include unknown, outdated or unavailable observations. Alternative services are advisory and their seat availability is not verified.

## Run the AWS SAM integration locally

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
| Lambda | Replay evaluation, live rescue, station board, reliability and watch operations |
| DynamoDB | Demo timetable and private, expiring journey watches indexed by next check time |
| EventBridge Scheduler | Invokes the monitor Lambda every five minutes to check due live journeys |
| Secrets Manager | RailRadar API credentials and Web Push VAPID settings |
| Web Push | Opt-in mobile and desktop browser notifications |

Private watches are keyed by the authenticated Cognito user. Lambda access is scoped to the specific tables, due index, and existing secrets. The public replay Lambda can read only the `WINTER_DEMO` fixture. The scheduled monitor queries the due-watch index instead of scanning the watch table.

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

## Mobile notifications

Open the hosted site on a supported phone or computer and sign in. Save a live journey or create a private notification rehearsal. Install the web app from your browser where supported. On iOS 16.4 or later, use Safari’s Share menu and Add to Home Screen. Open Fog Mode from the home screen, enable mobile notifications, and allow permission. Use Send test alert to verify the device subscription. The notification rehearsal can then simulate fog risk and recovery without relying on a live train event.

The monitor checks due journeys every five minutes, records changes and sends alerts to connected devices. Notification delivery depends on the device’s browser, permissions, connectivity, and operating system. The watch can be paused, removed, or have its notifications disabled from the app.

## Staging verification

The hackathon staging app is available at [Fog Mode](https://demo.djrdxmb87nyao.amplifyapp.com/). On December 18, 2026, the AWS stack completed its update and Amplify published the production build. The app, manifest, service worker and mobile icon returned HTTP 200. The deployed Lambda successfully retrieved a RailRadar station board, evaluated a live connection, returned historical reliability samples, and created a simulated risk alert in a private notification rehearsal. Physical-device push delivery requires the mobile test above.

Staging is running on an active AWS Free account plan. AWS automatically expires the Free plan after six months or when its credits run out. Keep the account on the Free plan and monitor the remaining credits in the AWS Billing and Cost Management console. See [AWS Free plan details](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html).
