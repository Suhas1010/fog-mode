import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { createRailRadarClient } from './railradar.js';

const local = process.env.AWS_SAM_LOCAL === 'true';
const localConfig = local && process.env.DYNAMODB_ENDPOINT
  ? {endpoint:process.env.DYNAMODB_ENDPOINT,region:'us-east-1',credentials:{accessKeyId:'local',secretAccessKey:'local'}} : {};
export const db = DynamoDBDocumentClient.from(new DynamoDBClient(localConfig), {marshallOptions:{removeUndefinedValues:true}});
const secrets = new SecretsManagerClient({});
let railClient;
let pushConfig;

async function getSecret(id) {
  if (!id) throw new Error('Required backend secret is not configured.');
  const response=await secrets.send(new GetSecretValueCommand({SecretId:id}));
  if (!response.SecretString) throw new Error('Backend secret is empty.');
  return response.SecretString;
}

export async function railRadar() {
  if (!railClient) {
    const key=local && process.env.RAILRADAR_API_KEY ? process.env.RAILRADAR_API_KEY : await getSecret(process.env.RAILRADAR_SECRET_ID);
    railClient=createRailRadarClient(key.trim());
  }
  return railClient;
}

export async function vapid() {
  if (!pushConfig) pushConfig=JSON.parse(local ? process.env.VAPID_CONFIG : await getSecret(process.env.PUSH_SECRET_ID));
  return pushConfig;
}

let geminiKey: string | null | undefined;
export async function geminiConfig() {
  if(geminiKey===undefined) {
    const id=process.env.GEMINI_SECRET_ID;
    try {
      const secret=local && process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY : id ? await getSecret(id) : null;
      geminiKey=secret?.trim()||null;
    } catch { return null; }
  }
  return geminiKey ? {key:geminiKey,model:process.env.GEMINI_MODEL||'gemini-3.5-flash-lite'} : null;
}
