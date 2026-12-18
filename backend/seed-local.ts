import {readFile} from 'node:fs/promises';
import {DynamoDBClient, CreateTableCommand, waitUntilTableExists} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient, PutCommand} from '@aws-sdk/lib-dynamodb';

const table = 'fog-mode-local';
const client = new DynamoDBClient({
  endpoint:'http://127.0.0.1:8000',
  region:'us-east-1',
  credentials:{accessKeyId:'local', secretAccessKey:'local'}
});

try {
  await client.send(new CreateTableCommand({
    TableName:table,
    AttributeDefinitions:[{AttributeName:'id', AttributeType:'S'}],
    KeySchema:[{AttributeName:'id', KeyType:'HASH'}],
    BillingMode:'PAY_PER_REQUEST'
  }));
} catch (error) {
  if (error.name !== 'ResourceInUseException') throw error;
}

await waitUntilTableExists({client, maxWaitTime:30}, {TableName:table});
const fixture = JSON.parse(await readFile(new URL('../data/winter-demo.json', import.meta.url)));
await DynamoDBDocumentClient.from(client).send(new PutCommand({TableName:table, Item:fixture}));
console.log('Seeded WINTER_DEMO into local DynamoDB.');

const watchTable=process.env.WATCH_TABLE_NAME ?? 'fog-mode-watch-local';
try {
  await client.send(new CreateTableCommand({
    TableName:watchTable,
    AttributeDefinitions:[{AttributeName:'ownerId',AttributeType:'S'},{AttributeName:'activeKey',AttributeType:'S'},{AttributeName:'nextCheckAt',AttributeType:'N'}],
    KeySchema:[{AttributeName:'ownerId',KeyType:'HASH'}],
    GlobalSecondaryIndexes:[{IndexName:'DueIndex',KeySchema:[{AttributeName:'activeKey',KeyType:'HASH'},{AttributeName:'nextCheckAt',KeyType:'RANGE'}],Projection:{ProjectionType:'ALL'}}],
    BillingMode:'PAY_PER_REQUEST'
  }));
} catch (error) {
  if (error.name !== 'ResourceInUseException') throw error;
}
await waitUntilTableExists({client,maxWaitTime:30},{TableName:watchTable});
console.log('Local Guardian watch table is ready.');
