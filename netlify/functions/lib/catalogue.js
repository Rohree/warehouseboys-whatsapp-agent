// Sheets the agent can send. Files live in public/; swap a file there (same name) and redeploy to update it.
const BASE = process.env.URL || 'https://warehouseboys-wa-lead.netlify.app';

const SHEETS = {
  'house-addresses': { file: 'house-addresses.jpg', ask: 'Which design number do you like, 1 to 8?' },
  'backlit-addresses': { file: 'backlit-addresses.jpg', ask: 'Which backlit design do you like, 1 to 6?' },
  gates: { file: 'gates.jpg', ask: 'Which pattern do you like, 1 to 4, or would you like to see all 75?' },
  colours: { file: 'colours.jpg', ask: 'Which colour would you like?' },
  'gas-cages': { file: 'gas-cages.jpg', ask: 'Which size do you need, 1 to 6?' },
  'design-templates': { file: 'design-templates.pdf', ask: 'Which pattern number do you like, 1 to 75?' },
};

const sheetUrl = (sheet) => `${BASE}/${SHEETS[sheet].file}`;

module.exports = { SHEETS, sheetUrl };
