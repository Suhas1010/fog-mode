# Fog Mode

Fog Mode helps passengers decide whether they can make a winter rail connection with their own walking time. The first milestone uses an entirely simulated Lucknow → Kanpur Central → New Delhi timetable and independent replay clocks.

## Run locally

Install Node.js 22 LTS. From the project folder on Windows:

```powershell
npm.cmd install
npm.cmd test
npm.cmd run dev
```

Open the address printed by Vite. To create the static hosting build, run `npm.cmd run build`.

## Run the AWS SAM integration locally

Install [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html), Node.js 22 LTS and Docker Desktop. Start Docker Desktop and run these commands from the repository root:

```powershell
npm.cmd ci
cd backend
npm.cmd ci
cd ..
docker compose -f infrastructure/compose.yaml up -d
node backend/seed-local.mjs
cd infrastructure
sam validate
sam build
sam local start-api --docker-network fog-mode-local --env-vars local-env.json --region us-east-1
```

If SAM was installed in this project's `.sam-venv` on Windows, use `..\.sam-venv\Scripts\sam.exe` in place of `sam` in commands run inside `infrastructure`.

In a separate terminal, from the repository root:

```powershell
npm.cmd run dev:sam
```

The Vite page now routes requests through SAM's local HTTP API to the Lambda handler, which reads the seeded timetable from DynamoDB Local. These components run on your machine and require no AWS account credentials. The data is held in memory and is reseeded when the DynamoDB container restarts.

With the API running, execute `node infrastructure/smoke-local.mjs` from the repository root to verify the expected results and request validation over HTTP.

The local integration has been verified on Windows with SAM CLI 1.175.0 and the Node.js 22 Lambda runtime. The SAM template passes lint validation and builds successfully. The HTTP smoke test checks all five expected responses. The fog scenario returns a five-minute shortfall and the FM304 backup from the DynamoDB Local fixture.

To verify the Lambda separately, run the following from `infrastructure` while the DynamoDB container is running:

```powershell
sam local invoke EvaluateFunction --docker-network fog-mode-local --env-vars local-env.json --event fog-event.json --region us-east-1
```

Expect `marginMinutes` of `-5` and backup `FM304`. To stop the integration, stop the two terminal servers with Ctrl+C, then run `docker compose -f infrastructure/compose.yaml down` from the repository root.

## Replay

- On time: 17:40 ETA, 18:00 departure and 12-minute walk leave eight minutes.
- Fog delay: the new 17:53 ETA leaves the passenger five minutes short. FM203 at 18:03 is too early and FM304 at 19:10 is the earliest feasible later option.
- Stale update: the last report is 16 minutes old. The backup remains provisional.
- Recovery: the incoming arrival improves and the onward departure moves later.
- Next-day backup: the connection is confirmed departed and the alternative crosses midnight.

The form stores service selections and walking time in browser storage. Replay scenarios are independent per page. The fixture is fictional and contains no actual train observations or seat availability.

## Architecture and first AWS integration

React calls the same `backend/engine.mjs` decision function locally that the Lambda handler invokes. The public endpoint reads the `WINTER_DEMO` item from DynamoDB. The endpoint only accepts known fixture services, whole transfer minutes and scenario names. The planned full release adds authenticated passenger watches, authorized provider observations and notifications.

To connect the frontend to the deployed HTTP endpoint, copy `.env.example` to `.env.local` and configure `VITE_API_URL` with its public invoke URL. Do not put credentials in frontend environment variables.

The first AWS integration uses `backend/index.mjs` and `data/winter-demo.json`. Follow the PRD sections 8–10 for the console deployment. Current AWS account access and rail data provider access are pending. Hosted URL and verified delivery receipt are pending deployment.

The version-controlled public replay stack in `infrastructure/template.yaml` also supports deployment with AWS SAM after account setup and an authorized AWS CLI profile. Use separate staging and production stack names.

```powershell
cd infrastructure
aws sts get-caller-identity
sam validate
sam build
sam deploy --guided
```

Choose `fog-mode-staging` as the stack name and `ap-south-1` if available. Review the generated change set. Read the `ApiUrl` and `TableName` stack outputs, then seed the table with the fixture from PowerShell:

```powershell
node fixture-item.mjs | Set-Content -Encoding utf8 fixture-item.json
aws dynamodb put-item --table-name YOUR_TABLE_NAME --item file://fixture-item.json --region ap-south-1
```

Use the stack's region if different. Set the API URL in `.env.local`, build the frontend and upload the contents of `dist/` to Amplify Hosting. Update `SiteOrigin` in the SAM deployment to the actual Amplify HTTPS origin. The public stack is prepared for staging validation, which requires AWS access. The PRD's private journey infrastructure will be added in a later milestone.
