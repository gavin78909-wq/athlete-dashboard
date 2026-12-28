// A made-up athlete for "See a sample". Always labelled as sample data on the page.
import { addDays } from './summary.js';

export function sample(today) {
  const wiggle = (i, n) => Math.sin(i * 2.4 + n) * 0.6 + Math.sin(i * 0.9 + n * 3) * 0.4;
  const wellness = [], activities = [];
  const plan = { 0: ['Run', 'Long run', 17500, 5900, 146], 2: ['Run', 'Easy run', 8000, 2760, 139], 3: ['WeightTraining', 'Upper body', 0, 3000, 104],
    4: ['Run', 'Hill repeats', 9600, 3180, 157], 5: ['WeightTraining', 'Legs', 0, 3300, 112], 6: ['Ride', 'Easy spin', 24000, 3600, 128] };
  for (let i = 55; i >= 0; i--) {
    const day = addDays(today, -i);
    wellness.push({ id: day, sleepSecs: Math.round((i ? 7.3 + wiggle(i, 1) * 0.8 : 7.7) * 3600), hrv: Math.round(i ? 62 + wiggle(i, 2) * 7 : 65),
      restingHR: Math.round(i ? 48 + wiggle(i, 3) * 2 : 47), ctl: 48 + (55 - i) / 12, atl: 52 + wiggle(i, 4) * 6 });
    const p = plan[(55 - i) % 7];
    if (p) {
      const grow = 0.8 + (55 - i) / 200;
      activities.push({ id: `s${i}`, start_date_local: `${day}T07:10:00`, type: p[0], name: p[1], distance: Math.round(p[2] * grow), moving_time: Math.round(p[3] * grow), average_heartrate: p[4], device_name: null, source: null });
    }
  }
  return {
    name: 'Sam Sample', email: 'sam@example.com', wellness, activities,
    connections: ['garmin', 'progressive-overload'],
    race: { name: 'Spring half marathon', date: addDays(today, 68), meters: 21097.5 },
    lifts: [{ date: addDays(today, -1), name: 'Legs', exercises: [{ name: 'Back squat', sets: 4, weight: 185, reps: 6 }, { name: 'Romanian deadlift', sets: 3, weight: 155, reps: 8 }, { name: 'Walking lunge', sets: 3, weight: 40, reps: 12 }] }],
  };
}
