const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const serverSource = fs.readFileSync(path.join(root, 'src', 'server.js'), 'utf8');
const adminSource = fs.readFileSync(path.join(root, 'src', 'routes', 'admin.js'), 'utf8');
const { addCalendarMonths } = require('../src/download-expiry');

test('paid download directory is not exposed as static content', () => {
  assert.doesNotMatch(serverSource, /app\.use\('\/uploads\/files'\s*,\s*express\.static/);
});

test('unsafe requests require a same-origin source and payment notification remains available', () => {
  assert.match(serverSource, /'\/checkout\/newebpay\/notify', '\/checkout\/return'\]\.includes\(req\.path\)/);
  assert.match(serverSource, /new URL\(value\)\.host\.toLowerCase\(\) === expectedHost/);
});

test('sessions use secure production defaults', () => {
  assert.match(serverSource, /sameSite: 'lax'/);
  assert.match(serverSource, /secure: isProduction/);
  assert.match(serverSource, /saveUninitialized: false/);
});

test('slide deletion only permits image basenames', () => {
  assert.match(adminSource, /path\.basename\(String\(req\.body\.name/);
  assert.match(adminSource, /\(jpe\?g\|png\|webp\|gif\)/);
});

test('download expiry is three calendar months and clamps month-end dates', () => {
  const localDate = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
  assert.equal(localDate(addCalendarMonths(new Date(2026, 0, 31), 3)), '2026-4-30');
  assert.equal(localDate(addCalendarMonths(new Date(2026, 10, 30), 3)), '2027-2-28');
});
