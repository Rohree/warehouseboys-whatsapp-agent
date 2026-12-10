// Chat with the real agent in your terminal - nothing is sent to WhatsApp or ClickUp.
// Needs ANTHROPIC_API_KEY (in .env or the environment).
//   npm run simulate
// Commands: /tap <option>   /photo [caption]   /pin   /state   /reset   /quit
process.env.DRY_RUN = '1';
process.env.DEBOUNCE_MS = '0';
try {
  require('fs')
    .readFileSync(require('path').join(__dirname, '..', '.env'), 'utf8')
    .split('\n')
    .forEach((line) => {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, '');
    });
} catch {}
process.env.DRY_RUN = '1';

const readline = require('readline');
const store = require('../netlify/functions/lib/conversation-store');
const { recordInbound, processConversation } = require('../netlify/functions/lib/turn');
const { priority } = require('../netlify/functions/lib/lead');

const phone = '27000000001';
let n = 0;
const origLog = console.log;
console.log = (...args) => {
  if (args[0] === '[DRY_RUN send]') {
    const p = JSON.parse(args[1]);
    if (p.type === 'text') origLog(`\nAGENT: ${p.text.body}`);
    else if (p.type === 'image') origLog(`\nAGENT: [image ${p.image.link}] ${p.image.caption || ''}`);
    else if (p.type === 'document') origLog(`\nAGENT: [document ${p.document.link}] ${p.document.caption || ''}`);
    else if (p.interactive?.type === 'button') origLog(`\nAGENT: ${p.interactive.body.text}\n   buttons: ${p.interactive.action.buttons.map((b) => b.reply.title).join(' | ')}`);
    else if (p.interactive?.type === 'list') origLog(`\nAGENT: ${p.interactive.body.text}\n   list: ${p.interactive.action.sections[0].rows.map((r) => r.title).join(' | ')}`);
    return;
  }
  if (String(args[0]).startsWith('[DRY_RUN clickup')) return;
  origLog(...args);
};

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = () => rl.question('\nYOU: ', handle);

async function handle(line) {
  line = line.trim();
  if (line === '/quit') return rl.close();
  if (line === '/state') {
    const conv = await store.getConversation(phone);
    origLog(JSON.stringify({ priority: conv && priority(conv), mode: conv?.mode, lastStep: conv?.lastStep, fields: conv?.fields }, null, 2));
    return ask();
  }
  if (line === '/reset') {
    await store.deleteConversation(phone);
    origLog('(conversation reset)');
    return ask();
  }
  n += 1;
  let message = { id: `sim${n}`, from: phone, type: 'text', text: { body: line } };
  if (line.startsWith('/tap ')) message = { id: `sim${n}`, from: phone, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'x', title: line.slice(5) } } };
  if (line.startsWith('/photo')) message = { id: `sim${n}`, from: phone, type: 'image', image: { id: `media${n}`, mime_type: 'image/jpeg', caption: line.slice(7) || undefined } };
  if (line === '/pin') message = { id: `sim${n}`, from: phone, type: 'location', location: { latitude: -25.7479, longitude: 28.2293, name: 'Home', address: '12 Oak Street, Hatfield, Pretoria, 0083' } };
  await recordInbound(phone, message, { profileName: 'Test Customer' });
  try {
    await processConversation(phone);
  } catch (err) {
    origLog('ERROR', err.message);
  }
  ask();
}

origLog('Warehouse Boys agent simulator. Say hi. (/tap Gate, /photo, /pin, /state, /reset, /quit)');
ask();
