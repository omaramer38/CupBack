# CupBack Real-Time Communications & Customer Order Updates

## Customer order tracking

Customer order state is authoritative only in the backend. Customers use a
session-authenticated SSE stream for prompt foreground updates and REST for
authoritative reads.

1. The app fetches the active order and recent history after launch or
   customer-session restoration.
2. Opening order tracking immediately fetches `GET /api/orders/:orderId`.
   Periodic tracking reads are disabled; the authenticated SSE stream updates
   foreground state, and FCM foreground messages trigger an authoritative REST
   refresh.
3. On app resume, the app refreshes the tracked order or synchronizes the
   active order and recent history. A notification tap fetches the order from
   REST before opening its tracking screen.
4. SSE and FCM may report the same status transition. Flutter suppresses a
   duplicate local notification for the same order and state. Notification
   payload status fields are never used as authoritative order state.

The order-specific REST endpoint requires a current customer bearer session
and returns an order only when its stable `customerId` matches that session.
Unknown and other-customer order IDs return the same not-found response.
Customer device registration and deletion continue to require the authenticated
customer session. Device ownership and FCM delivery are based on stable
`customer_id`, not client-provided phone numbers. Customer logout submits the
stored device ID with the authenticated session; the backend deletes only that
customer's matching device and revokes the session in one database transaction.
Logout without a reachable backend can still leave server-side cleanup pending.

FCM is best-effort and does not guarantee delivery, ordering, or arrival while
the app is terminated. When FCM is unavailable, the active customer SSE stream
and app-resume synchronization still reconcile state through REST.
Background/terminated notification display depends on platform notification
permissions and valid Firebase/APNs setup.

## Café, owner, and KDS event streams

`GET /api/events` accepts an authenticated owner session or customer bearer
session. Owner streams remain café-scoped for the owner dashboard and KDS.
Customer streams are authorized only from the bearer session's stable
`customerId`; phone headers, phone query parameters, and order IDs are not
authentication. Customer clients do not request an order-specific stream:
they receive only events whose top-level `customerId` matches their session.
The server closes expired customer streams, and new connections must pass
current session validation.

The owner SSE broadcaster, 25-second server heartbeat, Redis
`cupback:committed-events` subscriber, BullMQ worker, and transactional outbox
remain shared infrastructure. Owner and customer clients reconnect with
bounded exponential backoff; owner clients refresh café data after
reconnecting, while customer clients refresh their current customer data.
Event forwarding remains filtered by café for owners and stable customer ID
for customers.

## FCM order notifications

The existing outbox worker sends customer updates for actual order-state
transitions to `preparing`, `ready`, `done`, or `rejected`. Repeated edits that
leave the state unchanged do not create another customer status notification.
Device lookup remains scoped to enabled devices owned by the order's stable
customer ID; missing customer ownership skips delivery.

Android foreground messages display a local notification; background and
terminated notification payloads are displayed by Android. The Android
`cupback_order_updates` channel is created during app initialization before
device registration. The order ID is used only to request current state from
the authenticated REST API; payload status is not authoritative. Notification
taps load the order through that authenticated API. Invalid FCM tokens are
disabled by the existing worker flow.

Push-device rows created before ownership was recorded remain unassigned.
They are not automatically deleted, merged, or assigned to customers.
Reconciliation requires separately verified ownership.

iOS background delivery is not verified. APNs configuration and testing on an
iOS device remain required before claiming iOS push support.
