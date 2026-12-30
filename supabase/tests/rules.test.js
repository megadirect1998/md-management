import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dailyWage } from '../../src/rules.ts'

test('하루 금액', () => assert.equal(dailyWage(3000000), 114832))
