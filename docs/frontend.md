# Social frontend integration

The shell loads community names and unread conversation counts from authenticated APIs. It subscribes to message events to refresh the count. The leaderboards route shows an honest unavailable state until ranking data is implemented; the former hardcoded student examples and unused mock data have been removed.

Social routes load separate JavaScript chunks behind a `Suspense` fallback. A route-level error boundary offers a retry after a rendering failure. The feed caches a query result for 15 seconds, invalidates on local mutations, cancels obsolete requests, and uses cursor pagination with an intersection observer plus a manual load button. Initial feed loading uses a skeleton. Attachment images use lazy loading. Votes, saves, comment votes, and post deletion update immediately and roll back if the API rejects the action.

The frontend still relies on server responses for authorization and persistent state. Browser tests cover the main desktop and mobile signup, profile, community, feed, and notification flows. Other social page layouts have their own loading and empty states; a shared query library is not used.
