'use strict';

const { randomUUID } = require('node:crypto');

async function sendOpenAILead(reference) {
  const key = process.env.OPENAI_CONVERSIONS_API_KEY;
  const pixelId = process.env.OPENAI_ADS_PIXEL_ID;
  if (!key || !pixelId || typeof reference !== 'string' || !reference || reference.length > 2048 || /\s/.test(reference)) return;

  try {
    const response = await fetch(`https://bzr.openai.com/v1/events?pid=${encodeURIComponent(pixelId)}`, {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(1500),
      body: JSON.stringify({
        validate_only: false,
        integration_source: 'iabrazil',
        events: [{
          id: randomUUID(),
          type: 'lead_created',
          timestamp_ms: Date.now(),
          action_source: 'web',
          source_url: 'https://iabrazil.com/',
          oppref: reference,
          opt_out: true,
          data: { type: 'customer_action' },
        }],
      }),
    });
    if (!response.ok) console.warn('openai-ads: conversion rejected', response.status);
  } catch {
    console.warn('openai-ads: conversion request failed');
  }
}

module.exports = { sendOpenAILead };
