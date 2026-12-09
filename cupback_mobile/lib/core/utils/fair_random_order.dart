import 'dart:math';

/// Generates a per-visit Fisher-Yates permutation keyed by stable item IDs.
///
/// Why client-side per-visit shuffling:
/// - Keeps PostgreSQL/Redis/ETag responses deterministic & cheaply cacheable.
/// - Prevents permanent top-spot priority across cafés/offers/cards.
/// - Preserves stable card positions while typing in search or tapping filters/favorites,
///   then re-shuffles on tab switch, pull-to-refresh, or app restart.
class FairRandomOrder {
  final Random _rng;
  final Map<String, int> _ranks = <String, int>{};

  FairRandomOrder([Random? rng]) : _rng = rng ?? Random();

  void reset() {
    _ranks.clear();
  }

  void _assignMissing(Iterable<String> keys) {
    final missing = <String>[];
    final seenInBatch = <String>{};
    for (final key in keys) {
      if (!_ranks.containsKey(key) && seenInBatch.add(key)) {
        missing.add(key);
      }
    }
    if (missing.isEmpty) return;

    for (var i = missing.length - 1; i > 0; i--) {
      final j = _rng.nextInt(i + 1);
      final tmp = missing[i];
      missing[i] = missing[j];
      missing[j] = tmp;
    }

    final base = _ranks.length;
    for (var i = 0; i < missing.length; i++) {
      _ranks[missing[i]] = base + i;
    }
  }

  int rankOf(String key) =>
      _ranks.putIfAbsent(key, () => _ranks.length + _rng.nextInt(100000));

  List<T> arrange<T>(Iterable<T> items, String Function(T item) keyOf) {
    final list = items.toList();
    if (list.length <= 1) return list;
    _assignMissing(list.map(keyOf));
    list.sort((a, b) => rankOf(keyOf(a)).compareTo(rankOf(keyOf(b))));
    return list;
  }

  /// Places admin-pinned IDs first in their exact curated order (`1..pinnedCount`),
  /// and arranges all remaining items with per-visit fair random ordering.
  List<T> arrangeWithPins<T>(
    Iterable<T> items,
    String Function(T item) keyOf, {
    String orderMode = 'random',
    List<String> pinnedIds = const [],
    int pinnedCount = 0,
  }) {
    final list = items.toList();
    if (list.length <= 1) return list;
    if (orderMode != 'pinned_then_random' ||
        pinnedCount <= 0 ||
        pinnedIds.isEmpty) {
      return arrange(list, keyOf);
    }

    final activePins = pinnedIds.take(pinnedCount).toList(growable: false);
    final pinRank = <String, int>{
      for (var i = 0; i < activePins.length; i++) activePins[i]: i,
    };

    final pinned = <T>[];
    final unpinned = <T>[];
    for (final item in list) {
      final key = keyOf(item);
      if (pinRank.containsKey(key)) {
        pinned.add(item);
      } else {
        unpinned.add(item);
      }
    }

    if (pinned.length > 1) {
      pinned.sort((a, b) => pinRank[keyOf(a)]!.compareTo(pinRank[keyOf(b)]!));
    }
    if (unpinned.length <= 1) {
      return [...pinned, ...unpinned];
    }
    return [...pinned, ...arrange(unpinned, keyOf)];
  }
}
