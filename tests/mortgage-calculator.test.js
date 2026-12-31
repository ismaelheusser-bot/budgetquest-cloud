'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.resolve(__dirname, '..', 'mortgage-calculator.js'), 'utf8');
const context = vm.createContext({});
vm.runInContext(source, context, { filename: 'mortgage-calculator.js' });
const { calculate, scenarios, affordability } = context.BudgetQuestMortgage;
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} statt ${expected}`);

const input = { price: 900000, equity: 180000, rate1: 1.5, rate2: 2, years: 15, maintenance: 1 };
const result = calculate(input);
close(result.mortgage, 720000);
close(result.first, 600000);
close(result.second, 120000);
close(result.interest1, 9000);
close(result.interest2, 2400);
close(result.amortization, 8000);
close(result.annual, 28400);
close(result.monthly, 28400 / 12);

assert.equal(calculate({ ...input, equity: 1000000 }).mortgage, 0);
assert.equal(calculate({ ...input, equity: 1000000 }).averageRate, 0);
assert.equal(calculate({ ...input, price: '' }).annual, 0);

const shifted = scenarios({ ...input, rate1: 0.5 });
assert.equal(shifted[0].rate1, 0, 'Zinssätze dürfen nicht negativ werden.');
close(shifted.find(item => item.shift === 1).monthly - shifted.find(item => item.shift === 0).monthly, 600);

const plan = { annualGross: 180000, calcInterest: 5, affordabilityShare: 33 };
close(affordability(input, plan).costs, 53000);
assert.equal(affordability(input, plan).ok, true);
assert.equal(affordability(input, { ...plan, annualGross: 150000 }).ok, false);
assert.equal(affordability(input, { ...plan, annualGross: 0 }).share, null);

console.log('✅ Hypothekenrechner geprüft.');
