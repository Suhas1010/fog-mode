# Fog Mode

**Will I catch my next train?** Fog Mode helps passengers on Indian Railways answer that question. It watches both trains, accounts for the time needed to change platforms, and suggests a backup service when a connection is at risk.

[Open the live app](https://demo.djrdxmb87nyao.amplifyapp.com/) · [Try the sample journey](https://demo.djrdxmb87nyao.amplifyapp.com/?demo=tour)

## Why I built it

Winter fog has disrupted trains around **Delhi, Kanpur Central, Prayagraj, and Pandit Deen Dayal Upadhyaya Junction**, affecting passengers travelling towards Patna. In one reported disruption, the **Shramjeevi Express** ran two hours late and the **Magadh Express** ran four hours late. For someone changing trains, the question is whether their next service will still be there when they reach the platform. [Read the report](https://timesofindia.indiatimes.com/city/patna/many-trains-delayed-due-to-foggy-weather/articleshow/116941883.cms)

## How it works

| What Fog Mode checks | How it helps |
|---|---|
| **Both trains** | RailRadar supplies running reports for each train. Fog Mode compares the first train’s arrival and the next train’s departure at the same station. |
| **Time to change** | It subtracts your walking time and safety buffer from the gap. A 20-minute connection with a 12-minute transfer leaves **8 minutes to spare**. |
| **Freshness of updates** | If reports go stale near your transfer, the app tells you the timing is uncertain. |
| **Fog along the route** | Open-Meteo supplies visibility forecasts and weather codes. These indicate fog risk; the cause of a specific delay can remain unknown. |

## Why you might get two alerts

1. **Connection at risk.** A fresh report shows you may reach the platform too late. The alert tells you how many minutes you’re short and names a possible backup when one is available.
2. **Connection recovered.** Fog Mode keeps checking both trains. If two distinct, fresh updates show enough time to change, you receive a recovery alert. This can happen when your first train makes up time or your next train is delayed too.

Live alerts depend on actual running reports. The **sample journey** uses simulated reports and an eight-second timer so you can experience both outcomes. [Live train lookup](backend/rescue.ts) · [Alert rules](backend/guardian.ts) · [Sample journey data](data/winter-demo.json)

## How AWS delivers an alert

**Amplify** hosts the app and **Cognito** handles sign-in. After you save a live journey and enable notifications on your phone, AWS keeps monitoring it in the background.

```mermaid
flowchart TD
    A[EventBridge schedules a check] --> B[Lambda evaluates the connection]
    R[RailRadar reports for both trains] --> B
    D[(DynamoDB stores the journey and previous alerts)] <--> B
    B --> C{Does the passenger need an update?}
    C -->|Yes| S[SNS triggers the delivery Lambda]
    S --> P[Web Push delivers the phone notification]
    C -->|No| W[Wait for the next check]
```

## Run locally

Install **Node.js 22**, then run from the project folder:

```sh
npm ci
npm --prefix backend ci
npm run dev
```

Open the local URL and select **Try a sample journey**. The sample works without AWS credentials or API keys.

## Configure your own AWS deployment

1. **Prepare the site and credentials.** Create an Amplify Hosting app and note its HTTPS address. Configure the AWS CLI and install the AWS SAM CLI. The hosted Fog Mode deployment uses `ap-southeast-2` (Sydney).
2. **Create two secrets** in AWS Secrets Manager in your deployment region. Store the RailRadar API key as plain text. Store the Web Push configuration as JSON with `subject`, `publicKey`, and `privateKey` from your VAPID setup. Copy each secret’s ARN.
3. **Deploy the backend.** After installing the dependencies above, run the following from the project root. During guided setup, enter your exact site origin **without a trailing slash**, plus the two secret ARNs, for `SiteOrigin`, `RailRadarSecret`, and `PushSecret`.

```sh
npm run build:backend
cd infrastructure
sam build
sam deploy --guided --region ap-southeast-2
```

4. **Connect the frontend.** In the project root, create `.env.local` using the three corresponding CloudFormation stack outputs:

```dotenv
VITE_API_URL=<ApiUrl>
VITE_COGNITO_DOMAIN=<CognitoDomain>
VITE_COGNITO_CLIENT_ID=<CognitoClientId>
```

5. **Publish and check delivery.** From the project root, run `npm run build` and publish the contents of `dist/` to Amplify Hosting. Open your deployed site, save a live journey, enable alerts on your phone, and select **Send test alert to this device**. [AWS infrastructure template](infrastructure/template.yaml) · [Notification delivery code](backend/notification.ts)

---

I built Fog Mode as a solo project for [Winter Hacks, part of the WeMakeDevs Bharat Builds Tour](https://www.wemakedevs.org/aws/winter), held in collaboration with AWS Builder Center.
