# Fog Mode

Fog Mode helps railway passengers in India avoid being stranded when a railway delay threatens their next train. Tell Fog Mode which two trains you are taking and where you change. It checks their latest running information, estimates whether you can make the connection and alerts your phone if that changes.

[Open the Fog Mode staging app](https://demo.djrdxmb87nyao.amplifyapp.com/)

## How to protect your connection

1. Open [Fog Mode](https://demo.djrdxmb87nyao.amplifyapp.com/) and select **Sign in to check my connection**. Sign in with your email address.
2. Choose your first train, next train, interchange station and final destination. Use the train names if you do not know the numbers. Enter each train's date at its originating station.
3. If you need more time to change trains, open **Walking time and extra safety**. Select **Check my connection** to see if you have enough time and review any alternatives.
4. Select **Save and turn on alerts**. Under **Get mobile alerts**, select **Enable alerts on this device** on your phone. The app rechecks your trains while you travel and can warn you if the connection becomes uncertain or at risk.

## Why we built Fog Mode

Winter fog regularly disrupts train services in northern India. For passengers who need to change trains, a delay can mean missing an onward service, waiting hours at a station or having to find another route on short notice.

Fog Mode regularly compares current RailRadar train observations with the time you need to change platforms. For supported station areas, a weather forecast also indicates potential fog risk. If your next train looks unreachable, the app checks available recovery services and can suggest changing at an earlier station. This gives you more time to review your options before a missed connection.

RailRadar provides observed and scheduled service information. The app shows when information is stale or unavailable. Alternative train seat availability and ticket validity need to be confirmed separately.

## Receive alerts on your phone and computer

Fog Mode is an installable progressive web app (PWA). You can connect both your Android phone and your desktop browser to the same saved journey. Sign in with the same account on each device and enable alerts separately. Your saved journey supports up to five registered devices.

### Android

1. On Android, open Chrome and visit the [Fog Mode staging app](https://demo.djrdxmb87nyao.amplifyapp.com/).
2. Tap the three-dot menu next to the address bar.
3. Choose **Install and create shortcut**, then **Install**. Depending on the Chrome version, the command may appear as **Install app** or **Add to Home screen**.
4. Follow the prompts and open Fog Mode from your phone's home screen.
5. Sign in and save your live two-train connection by selecting **Save and turn on alerts**, or open the already saved connection on your phone.
6. Select **Enable alerts on this device** and tap **Allow** when Chrome requests permission. Check for the status **Alerts enabled on this device**.
7. Select **Send test alert to this device** on your phone. Check your notification shade, including after switching away from the app.

[Official Google Chrome installation instructions](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en-001)

### Desktop

1. Open Fog Mode in a supported desktop browser such as Chrome or Edge and sign in to the same account.
2. Open your saved connection and choose **Enable alerts on this device**. Accept the browser's notification permission request.
3. Select **Send test alert to this device** from your desktop and check your computer's notification centre.

- **Multi-device behavior:** Routine journey alerts go to all registered devices (up to 5 per saved journey), while test alerts target only the device you test from. Use **Disable alerts on this device** to remove one device without affecting others, or remove the saved journey to stop all monitoring.
- **Migrating an older subscription:** Choose **Enable alerts on this device** or **Reconnect this device**—Fog Mode recognizes a matching browser subscription and moves it to the device list.
- **iOS (16.4+):** Open the site in Safari, tap **Share → Add to Home Screen**, and open the installed web app before enabling notifications.

### Troubleshooting Android alerts

- Open Fog Mode from its installed home-screen icon, sign in, and confirm this device is registered.
- Allow notifications for Fog Mode in Chrome site settings (**Site settings → Notifications**) and in Android (**Settings → Apps → Chrome → Notifications**, plus the installed Fog Mode app if listed separately). See [Chrome notification settings](https://support.google.com/chrome/answer/3220216?co=GENIE.Platform%3DAndroid&hl=en-GB).
- Ensure Do Not Disturb is not blocking notifications and the phone has internet access.
- Return to Fog Mode, tap **Reconnect this device** or **Enable alerts on this device**, then **Send test alert to this device**. Check the alert history for delivery status (`queued`, `sent`, or receipt confirmation).

The scheduler checks due watches every 5 minutes, and live checks adapt to timing, risk, and available RailRadar quota (typically every 5, 10, or 15 minutes near the journey). Delivery depends on Web Push support, permission, connectivity, and OS settings. You can pause or remove a watch at any time.

## Other travel tools

Open **Need help finding trains?** if you have yet to choose your train services.

- **Search direct trains** helps you find trains between stations and check their latest status, route, and available platform information. Select the date you plan to board and search by station or city name.
- **Ask AI Travel Guide** is available when you need help comparing direct and connecting routes. Enter your travel date, arrival deadline or priority, then review the timetable options and practical next steps. Gemini can choose among verified routes. The Guide also works with the app's own journey rules when Gemini is unavailable.

## Winter fog corridors to explore

Historical reports document recurring winter rail disruption across northern India. These corridors are useful examples for exploring live services and seeing how Fog Mode helps evaluate onward connections.

| Corridor | Evidence from previous winter disruption |
| --- | --- |
| New Delhi → Patna | Fog led to substantial delays on the main line through Kanpur and Deen Dayal Upadhyaya Junction. [Times of India](https://timesofindia.indiatimes.com/city/patna/dense-fog-throws-rail-services-off-track-on-delhi-patna-route/articleshow/126077099.cms) |
| New Delhi → Lucknow | Delhi-bound Tejas services from Lucknow were among the affected trains during heavy fog. [Times of India](https://timesofindia.indiatimes.com/city/delhi/dense-fog-in-city-sends-train-travel-haywire/amp_articleshow/126063187.cms) |
| Prayagraj → New Delhi | Fog caused substantial departure delays for the Delhi-bound Prayagraj Express. [Hindustan Times](https://www.hindustantimes.com/cities/lucknow-news/dense-fog-hits-rail-traffic-prayagraj-pax-face-long-delays-101765910808533.html) |
| Ajmer → Amritsar | North Western Railway announced seasonal cancellations for both directions of the Ajmer–Amritsar service. [Times of India](https://timesofindia.indiatimes.com/city/jaipur/winter-fog-disrupts-rail-travel-cancellations-impact-golden-temple-pilgrims-kolkata-passengers/articleshow/135031451.cms?frm=save_for_later_amp) |

Current train observations and published service schedules come from RailRadar. Historical reports establish the context for the project. A live train delay can occur for many reasons and the app does not determine whether fog caused a particular disruption.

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

The [developer replay](https://demo.djrdxmb87nyao.amplifyapp.com/?demo=1) uses a fixed fictional timetable to test transfer calculations and notification transitions. Passenger journey protection uses live RailRadar data. Use the developer replay to verify the cases below. The phone's Web Push subscription can also be tested using **Test mobile alerts with a practice connection** when a live journey is unavailable.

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

### How the alerts work

The app compares the estimated arrival of the first train with the estimated departure of the second at the interchange. The available transfer margin equals departure minus arrival minus the passenger's walking time and safety buffer. A fresh delay to the second train can increase that margin. An old or missing onward estimate cannot grant extra time, and marks the result uncertain. Live observations older than fifteen minutes are treated as stale.

| Condition | Alert behavior |
| --- | --- |
| Comfortable transfer margin | No alert |
| Less than five minutes of margin | Early warning within 45 minutes of transfer, or after two distinct fresh risky observations |
| Negative margin using fresh timings | Connection risk alert with a provisional alternative if available |
| Missing or stale information near the transfer | One uncertainty heads-up per episode |
| Confirmed cancellation or departure | Immediate provider-status notification; ask the passenger to check alternatives if they have not boarded |
| Material improvement from a fresh onward delay | More-time-to-connect alert, once in a risk episode |
| Two distinct fresh observations show recovery | Recovery alert and rearm the risk episode |
| New actionable earlier interchange or near-term platform change | Updated guidance without repeating the same alert |

### Weather-based fog risk

The connection planner samples up to three upcoming station areas per train using route coordinates provided by RailRadar. It requests hourly forecast visibility, weather code, temperature, humidity and wind from [Open-Meteo](https://open-meteo.com/en/docs), then compares weather at the expected passage hour. Visibility below 200 metres is high forecast risk. Visibility below 1 km or explicit forecast fog codes indicate elevated risk. Otherwise usable forecast visibility indicates low risk for the sampled area. Missing data is unknown. These thresholds are informed by [India Meteorological Department visibility guidance](https://rmcnewdelhi.imd.gov.in/rwfc/uploads/ncr_forecast.pdf#page=2).

The app displays both trains' forecast risk and actual railway updates separately. There is no arbitrary fog-delay penalty: the provider's estimated times determine the connection calculation. Fog risk gives additional context before an approaching disruption, and the future ML-ready approach would require observed per-run delays matched to historical weather.

## AWS architecture

| Service | Responsibility |
| --- | --- |
| Amplify Hosting | TypeScript/React progressive web app over HTTPS |
| Cognito user pool | Email sign-in using an OAuth authorization code with PKCE |
| API Gateway HTTP API | Public `/evaluate` and JWT-protected live journey and watch endpoints |
| Lambda | Replay evaluation, station and train search, live rescue, station board, reliability, AI Travel Guide, watch operations and notification relay |
| DynamoDB | Demo timetable and private, expiring journey watches indexed by next check time |
| EventBridge Scheduler | Invokes the monitor Lambda every five minutes to check due live journeys |
| SNS | Private alert events from the journey monitor and authenticated API to the Web Push relay |
| Secrets Manager | RailRadar API credentials, Web Push VAPID settings and an optional Gemini API key |
| Web Push | Opt-in mobile and desktop browser notifications |

Private watches are keyed by the authenticated Cognito user. Lambda access is scoped to the specific tables, due index, and existing secrets. The public replay Lambda can read only the `WINTER_DEMO` fixture. The scheduled monitor queries the due-watch index instead of scanning the watch table.

Notification events are saved in the private watch before the API or monitor publishes an opaque watch identifier and alert identifier to a standard SNS topic. The watch item stores up to five distinct Web Push device subscriptions. The SNS-subscribed Lambda uses a conditional DynamoDB claim before sending a routine alert to the registered devices. A test alert follows the same route and targets the initiating device only. Expired subscriptions can be removed individually and duplicate SNS events cannot automatically retry an already-attempted push. Queue failures remain visible and eligible for retry during a later watch check. The alert history distinguishes queued, sent and unknown delivery outcomes, including device-specific information. The existing watch table, SNS topic and relay are reused for the multi-device feature; there are no additional AWS infrastructure resources, SMS channels or email subscriptions. Usage of the existing services counts toward the AWS Free plan credits.

Authenticated device registration uses a stable browser installation ID. `GET /watch?deviceId=<UUID>` returns the device's connection flag and the total registered device count. `POST /watch/push` accepts `{deviceId, subscription}` to register or `{deviceId, subscription: null}` to detach a single device. `POST /watch/push/test` accepts `{deviceId}` for a targeted test. Device identifiers, Web Push endpoints and keys are excluded from the public watch summary. An older single-subscription watch is migrated when its existing subscription endpoint matches the re-registering browser.

Name-based search runs in the existing authenticated Guardian Lambda and uses the existing RailRadar API credential. It needs no additional AWS service or infrastructure resource.

The search API accepts authenticated POST requests at the following endpoints.

| Endpoint | Request body |
| --- | --- |
| `/live/stations` | `{ "q": "New Delhi" }` |
| `/live/trains` | `{ "q": "Tejas" }` |
| `/live/search` | `{ "origin": "NDLS", "destination": "PNBE", "date": "YYYY-MM-DD" }` with optional `byCity` |
| `/live/train` | `{ "number": "12309", "date": "YYYY-MM-DD" }` with optional `origin` and `destination` |
| `/live/guide` | `{ "origin": "NDLS", "destination": "PNBE", "date": "YYYY-MM-DD", "priority": "balanced" }` with optional `byCity`, `arrivalBy`, `preferences` and `question` |

Use the boarding date for route search and the returned service origin date for a specific train status request. This distinction supports trains that began their journey on a previous calendar day.

### AI Travel Guide architecture

The authenticated `/live/guide` endpoint coordinates specialized components inside the existing Guardian Lambda.

| Component | What it does |
| --- | --- |
| Journey planner | Retrieves direct services and one-change journeys from RailRadar, including actual station and date information. |
| Timing and risk evaluator | Calculates transfer windows, compares scheduled arrival with the requested deadline, and ranks eligible options using historical delay information when available. |
| Weather agent | Retrieves station-area visibility and fog forecasts for supported northern corridors with [Open-Meteo](https://open-meteo.com/en/docs). |
| Gemini travel guide | Chooses one eligible anonymized candidate and approved reason tags. The backend validates each selection and derives its explanation from verified facts. |
| Travel Guardian | Watches saved connections in the background, checks for recovery options, and sends mobile alerts. |

Only abstract candidate IDs, priorities, duration and risk features go to Gemini. Passenger free text is processed locally to identify timing or delay concerns. Train numbers, exact train times, station names, raw provider records and personal details stay in Fog Mode. The route, times and recovery actions are rendered using verified backend data. The rule-based guide remains available when Gemini is unconfigured or unavailable. Open-Meteo's forecast API is available for eligible [non-commercial use](https://open-meteo.com/en/pricing). Forecast conditions provide context for travel decisions and do not establish the cause of railway delays. Gemini uses text generation only without Google Search or Maps grounding.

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

### Optional Gemini API setup

Gemini is optional. Fog Mode can use the rule-based Guide with the original stack parameters and no additional API key.

1. Open [Google AI Studio's API keys page](https://aistudio.google.com/api-keys), sign in, and create an API key for a project on the Gemini API Free tier. Keep Cloud Billing disabled and check that the project has free quota for `gemini-3.5-flash-lite`. See Google's [API key instructions](https://ai.google.dev/gemini-api/docs/api-key) and [pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite).
2. In the staging AWS region, use the existing Secrets Manager service to store the key as a plaintext secret. Copy the secret's ARN for deployment. An extra secret may consume AWS Free plan credits. Keep the key out of `.env.local`, the frontend build, Git and command output.
3. Rebuild and update the existing SAM stack using its current `SiteOrigin`, `RailRadarSecret` and `PushSecret` values. Add `GeminiSecret=YOUR_GEMINI_SECRET_ARN` to the deployment's `--parameter-overrides`. The default `GeminiModel` is `gemini-3.5-flash-lite`. The Guardian Lambda receives permission to retrieve just that optional secret.

Google Free tier limits vary by project and model. Check the available quota in AI Studio before enabling the integration. The rule-based Guide remains available if that quota is exhausted, and the integration never changes the Google billing plan. See the official [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits).

## Staging verification

The staging app is live at [Fog Mode](https://demo.djrdxmb87nyao.amplifyapp.com/) (AWS SAM stack + Amplify Hosting, running on an AWS Free plan).

- **PWA & core API:** App, manifest, service worker, and mobile icon return HTTP 200; deployed Lambdas verified RailRadar station boards, live connection evaluation, historical reliability samples, route search (14 matches for Delhi–Patna), and live train status checks (including completed and cancelled services).
- **AI Travel Guide:** Verified end-to-end in AWS with `gemini-3.5-flash-lite` (Free tier, billing disabled), RailRadar timetable/journey planner, and Open-Meteo visibility forecasts; unauthenticated `/live/guide` requests are rejected.
- **Two-train protection & weather:** Verified live Kanpur (`CNB`) connection calculations and Open-Meteo route weather sampling in the deployed browser app with Cognito sign-in.
- **Multi-device SNS & Web Push:** Verified SNS topic → relay Lambda processing, legacy subscription migration, multi-device registration, targeted test alerts, and single-device removal using synthetic endpoints (`delivery_unknown`). Physical-device push receipt is verified using **Send test alert to this device** on an installed device.
- **Automated tests:** All backend unit tests pass (`npm.cmd test`).

> [!NOTE]
> Staging runs on an AWS Free plan (expires after 6 months or when credits are exhausted). Monitor remaining credits in the AWS Billing and Cost Management console. See [AWS Free plan details](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html).
