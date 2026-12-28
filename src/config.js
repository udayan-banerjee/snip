import 'dotenv/config';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Add it to your .env file (see .env.example).`);
  return value;
}

export const config = {
  databaseUrl: required('DATABASE_URL'),
  port: Number(process.env.PORT ?? 3000),
  allowCreate: process.env.ALLOW_CREATE !== 'false', // creation is on unless explicitly turned off
};