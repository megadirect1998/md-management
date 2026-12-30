/** 하루 통상임금. 데이터베이스의 daily_wage와 같아야 한다. */
export const dailyWage = (monthly: number) => Math.trunc((monthly / 209) * 8)
