# Athlete dashboard

A training dashboard and iPhone widgets built from your own Garmin data: readiness, sleep, HRV, workouts, a
week-by-week race plan, and a galaxy map of every session you've done this year. Claude sets it up for you and
refreshes it every morning.

**[See the demo and how it works →](https://gavin78909-wq.github.io/athlete-dashboard/)**

## You need

- A Garmin watch synced to Garmin Connect
- A GitHub account
- A Claude plan that includes Claude Code (claude.ai/code)
- For the widgets: an iPhone with iOS 26.4 or later and the Claude app

## Set it up

Step-by-step with pictures of each screen: **[setup guide →](https://gavin78909-wq.github.io/athlete-dashboard/start/)**

1. On this page, click **Use this template → Create a new repository**, and choose **Private**.
2. Go to [claude.ai/code](https://claude.ai/code) and start a session on your new repository.
3. Paste this and answer Claude's questions:

   > Set up my training dashboard and iPhone widgets. Follow CLAUDE.md.

Claude will ask about your goal race and training, help you add your Garmin key (in your environment
settings, never in chat), build the dashboard as a private page in your Claude account, make your iPhone widgets,
and schedule a daily refresh. To add the widgets, open that chat in the Claude app on your iPhone.

## Notes

- Your health data stays out of the repository. Only your goal and plan (`tools/config.json`) are committed.
- Lifting is optional. If you log lifts in an app with a Claude connector, Claude can add them.
- Background photos are from Unsplash. You can upload your own from the Customize button.
- Not affiliated with Garmin. Data is "derived in part from Garmin device data".
