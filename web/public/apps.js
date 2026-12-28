// Every app a person can connect, in the order the Profile tab shows them.
// `live: false` means the connection isn't built yet: the tile says "Coming soon" and can't be connected.
export const APPS = [
  { id: 'garmin', name: 'Garmin Connect', logo: '/apps/garmin.png', gives: 'Workouts, sleep, recovery and heart rate', at: 'Garmin', live: true },
  { id: 'progressive-overload', name: 'Progressive Overload', logo: '/apps/progressive-overload.svg', gives: 'Your lifts, sets and weights', at: 'Progressive Overload', live: true,
    // For people who don't have it yet. `ct` is the campaign name these downloads show under in App Store Connect.
    get: { say: 'Track your lifts. They show up here automatically.', appStore: 'https://apps.apple.com/app/apple-store/id6759585621?pt=128583208&ct=dashboard&mt=8', web: 'https://progressiveoverloadapp.com' } },
  { id: 'oura', name: 'Oura', logo: '/apps/oura.svg', gives: 'Sleep and recovery', at: 'Oura', live: false },
  { id: 'coros', name: 'COROS', logo: '/apps/coros.svg', gives: 'Workouts, sleep and heart rate', at: 'COROS', live: false },
  { id: 'polar', name: 'Polar', logo: '/apps/polar.svg', gives: 'Workouts, sleep and heart rate', at: 'Polar', live: false },
  { id: 'suunto', name: 'Suunto', logo: '/apps/suunto.svg', gives: 'Workouts and sleep', at: 'Suunto', live: false },
];
