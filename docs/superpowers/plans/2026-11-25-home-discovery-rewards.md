# Home Discovery and Rewards Visibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make home search and category filters affect cafe and drink results, and show the CupBack progress card on Home only when the customer's database backed history leaves one order before the reward.

**Architecture:** Filter the catalog already loaded in `AppState` at the Home screen using configured category IDs and bilingual cafe/product text. Derive loyalty progress from the customer's synchronized order history, and keep the full loyalty overview in Rewards.

**Tech Stack:** Flutter, Dart, existing customer order history API and `AppState`.

## Global Constraints

- Do not introduce a new backend or database schema for data already stored in customer order history.
- Preserve bilingual Arabic and English labels.
- Loyalty progress must use synchronized customer order history and ignore cancelled/rejected orders.

---

### Task 1: Make home discovery controls filter results

**Files:**
- Modify: `cupback_mobile/lib/screens/home_screen.dart`

**Interfaces:**
- Consume `AppState.cafes`, `AppState.categories`, and `Product` bilingual names/categories.
- Produce a filtered cafe list shared by the cafe carousel and trending drink list.

- [ ] Apply case-insensitive query matching to cafe names, categories, and product names in Arabic or English.
- [ ] Match the selected configured category ID against cafe and menu product categories, and reset invalid selections when category configuration changes.
- [ ] Render filtered cafe/drink results and an empty result message.

### Task 2: Bind Home loyalty teaser to customer data

**Files:**
- Modify: `cupback_mobile/lib/core/state/app_state.dart`
- Modify: `cupback_mobile/lib/screens/home_screen.dart`

**Interfaces:**
- Consume the existing synchronized order history.
- Expose per-cafe eligible order count and one-order-away reward progress.

- [ ] Derive loyalty counts from persisted order history while excluding cancelled/rejected records.
- [ ] Remove hardcoded six-stamp demo progress from Home.
- [ ] Show a reward teaser only for a cafe with one eligible order remaining; otherwise keep loyalty cards in Rewards.

### Task 3: Keep reward details database-backed

**Files:**
- Modify: `cupback_mobile/lib/screens/rewards_screen.dart`

- [ ] Ensure rewards cards use the same order history counts and configured per-cafe reward thresholds.
- [ ] Reconcile remaining-order sort with the same eligibility calculation as Home.
