# Athlete dashboard

A training dashboard built from your own Garmin data: readiness, sleep, HRV, workouts, a week-by-week race plan,
and a galaxy map of every session you've done this year. Claude sets it up for you and refreshes it every morning.

## You need

- A Garmin watch synced to Garmin Connect
- A GitHub account
- A Claude plan that includes Claude Code (claude.ai/code)

## Set it up

1. On this page, click **Use this template → Create a new repository**, and choose **Private**.
2. Go to [claude.ai/code](https://claude.ai/code) and start a session on your new repository.
3. Paste this and answer Claude's questions:

   > Set up my training dashboard. Follow CLAUDE.md.

Claude will ask about your goal race and training, help you add your Garmin key (in your environment
settings, never in chat), build the dashboard as a private page in your Claude account, and schedule a daily
refresh.

## Notes

- Your health data stays out of the repository. Only your goal and plan (`tools/config.json`) are committed.
- Lifting is optional. If you log lifts in an app with a Claude connector, Claude can add them.
- Background photos are from Unsplash. You can upload your own from the Customize button.
- Not affiliated with Garmin. Data is "derived in part from Garmin device data".
