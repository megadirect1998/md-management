import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dailyWage, noticeTask } from '../../src/rules.ts'

const b = { remaining: 5, urge_from: '2027-07-01', assign_by: '2027-10-31' }
const label = (now, done = {}, balance = b) => noticeTask(balance, done, now)?.label ?? null

test('날짜와 기록에 따라 촉진 단계가 바뀐다', () => {
  assert.equal(label('2027-06-30'), null)
  assert.equal(label('2027-07-01'), '촉구서 보낼 차례')
  assert.equal(label('2027-07-10'), '촉구서 보낼 차례')
  assert.equal(label('2027-07-11'), '촉구 기한 지남')
  assert.equal(label('2027-07-15', { urge: '2027-07-05' }), '계획서 기다리는 중')
  assert.equal(label('2027-07-16', { urge: '2027-07-05' }), '지정통보서 보낼 차례')
  assert.equal(label('2027-10-31', { urge: '2027-07-05' }), '지정통보서 보낼 차례')
  assert.equal(label('2027-11-01', { urge: '2027-07-05' }), '지정 기한 지남')
  assert.equal(label('2027-08-01', { urge: '2027-07-05', plan: '2027-07-09' }), '계획서 받음')
  assert.equal(label('2027-11-01', { urge: '2027-07-05', assign: '2027-09-01' }), '지정통보 완료')
  assert.equal(label('2027-07-05', {}, { ...b, remaining: 0 }), null)
})
test('하루 금액', () => assert.equal(dailyWage(3000000), 114832))
