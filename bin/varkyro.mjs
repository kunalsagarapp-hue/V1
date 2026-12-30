#!/usr/bin/env node
import { VarkyroClient } from '../sdks/javascript/src/index.js';

const args = process.argv.slice(2);
const command = args[0] || 'help';

function printHelp() {
  console.log(`
Varkyro Developer CLI — MMD Core Infrastructure

Usage:
  varkyro <command> [options]

Commands:
  health                         Check API and MMD Core server health
  send --to=<email> --subject=<s> Send a transactional email
  domains list                   List verified and pending domains
  keys list                      List active API keys in workspace
  help                           Display command help

Options:
  --api-key=<key>                Varkyro API Key (or set VARKYRO_API_KEY env)
  --base-url=<url>               Backend API URL (default: https://varkyro.com)
`);
}

function parseFlags() {
  const flags = {};
  for (const arg of args.slice(1)) {
    if (arg.startsWith('--')) {
      const [k, ...v] = arg.slice(2).split('=');
      flags[k] = v.join('=') || true;
    }
  }
  return flags;
}

async function run() {
  const flags = parseFlags();
  const apiKey = flags['api-key'] || process.env.VARKYRO_API_KEY || 'vk_live_cli_preview';
  const baseUrl = flags['base-url'] || process.env.VARKYRO_BASE_URL || 'http://127.0.0.1:3000';

  if (command === 'help' || command === '--help' || command === '-h') {
    printHelp();
    return;
  }

  const client = new VarkyroClient({ apiKey, baseUrl });

  try {
    switch (command) {
      case 'health': {
        const h = await client.health();
        console.log('Varkyro MMD Health:', JSON.stringify(h, null, 2));
        break;
      }
      case 'send': {
        const to = flags.to;
        const subject = flags.subject || 'Test from Varkyro CLI';
        const text = flags.text || 'Hello from Varkyro Developer CLI';
        if (!to) {
          console.error('Error: --to=<email> required.');
          process.exit(1);
        }
        const res = await client.emails.send({ to, subject, text, from: 'cli@varkyro.com' });
        console.log('Email dispatched:', JSON.stringify(res, null, 2));
        break;
      }
      case 'domains': {
        const doms = await client.domains.list();
        console.log('Domains:', JSON.stringify(doms, null, 2));
        break;
      }
      case 'keys': {
        const keys = await client.apiKeys.list();
        console.log('API Keys:', JSON.stringify(keys, null, 2));
        break;
      }
      default:
        console.error(`Unknown command: ${command}`);
        printHelp();
        process.exit(1);
    }
  } catch (err) {
    console.error('CLI Error:', err.message || err);
    process.exit(1);
  }
}

void run();
