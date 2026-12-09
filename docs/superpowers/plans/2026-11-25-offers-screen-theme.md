# Offers Screen and Theme Ownership Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the static Offers screen with live cafe offers, make offer cards open their cafe, and apply platform theme tokens throughout customer pages while keeping cafe owner branding scoped to cafe details.

**Architecture:** Return active offers and cafe metadata in one customer catalog endpoint backed by one PostgreSQL query (or one in-memory traversal). Load this collection once in `AppState`. Extend the shared palette with the configured radius and use it on Offers; map the cafe owner's radius preset only inside `CafeDetailsScreen`.

**Tech Stack:** Flutter/Dart, Node.js, PostgreSQL, existing `CafeOffer`, `AppState`, and `ThemeExtension<AppPalette>`.

## Global Constraints

- Do not issue a request per cafe when building the Offers screen.
- Keep platform theme tokens outside `CafeDetailsScreen`; keep owner branding scoped inside that screen.
- Offer actions must navigate to the matching cafe.

---

### Task 1: Add one bulk active-offers endpoint

**Files:**
- Modify: `server/index.js`

- [ ] Return active offers with cafe IDs from one PostgreSQL join, or one in-memory traversal in JSON storage mode.

### Task 2: Replace static Offers content and route interactions

**Files:**
- Modify: `cupback_mobile/lib/core/services/backend_service.dart`
- Modify: `cupback_mobile/lib/core/state/app_state.dart`
- Modify: `cupback_mobile/lib/screens/offers_screen.dart`

- [ ] Fetch and cache active offers once; feature the newest offer and show remaining offers compactly.
- [ ] Open the owning cafe from either card and remove fake offer-application feedback.

### Task 3: Apply theme radius with the correct owner boundary

**Files:**
- Modify: `cupback_mobile/lib/core/theme/app_palette.dart`
- Modify: `cupback_mobile/lib/core/theme/app_theme.dart`
- Modify: `cupback_mobile/lib/screens/offers_screen.dart`
- Modify: `cupback_mobile/lib/screens/cafe_details_screen.dart`

- [ ] Carry platform border radius through the shared palette for global pages.
- [ ] Parse owner radius preset inside cafe details and apply it only to that scoped theme.
