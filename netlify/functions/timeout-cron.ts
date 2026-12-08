import type { Config } from '@netlify/functions';
import { handleTimeoutSweep } from '../../src/backend/gameHandlers';

export default async function handler() {
  const res = await handleTimeoutSweep();
  return Response.json(res.body, { status: res.status });
}

export const config: Config = {
  schedule: '* * * * *',
};
