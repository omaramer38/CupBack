import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';

/// Lightweight persistent disk image cache built on `dart:io` + `Image.file`,
/// avoiding repeated downloads of banner, cafe, and product images from S3/CloudFront.
class DiskImageCache {
  DiskImageCache._();

  static const int _maxCacheFiles = 60;
  static const int _maxCacheBytes = 40 * 1024 * 1024;
  static const int _maxSingleImageBytes = 5 * 1024 * 1024;

  static final Map<String, Future<File?>> _inFlight = <String, Future<File?>>{};
  static final HttpClient _client = HttpClient()
    ..connectionTimeout = const Duration(seconds: 6)
    ..idleTimeout = const Duration(seconds: 15);
  static bool _pruning = false;

  static String _cacheKey(String url) {
    // 64-bit FNV-1a hash + length for collision-safe filenames without extra dependencies.
    var hash = 0xcbf29ce484222325;
    for (final byte in utf8.encode(url)) {
      hash ^= byte;
      hash = (hash * 0x100000001b3) & 0x7fffffffffffffff;
    }
    return '${hash.toRadixString(16)}_${url.length}';
  }

  static Future<Directory> _cacheDir() async {
    final dir = Directory('${Directory.systemTemp.path}/cupback_img_cache');
    if (!await dir.exists()) {
      await dir.create(recursive: true);
    }
    return dir;
  }

  static Future<void> _pruneCacheIfNeeded(Directory dir) async {
    if (_pruning) return;
    _pruning = true;
    try {
      final entries = <({File file, int size, DateTime modified})>[];
      var totalBytes = 0;
      await for (final entity in dir.list()) {
        if (entity is! File || !entity.path.endsWith('.img')) continue;
        final stat = await entity.stat();
        totalBytes += stat.size;
        entries.add((file: entity, size: stat.size, modified: stat.modified));
      }
      if (entries.length <= _maxCacheFiles && totalBytes <= _maxCacheBytes) {
        return;
      }
      entries.sort((a, b) => a.modified.compareTo(b.modified));
      var count = entries.length;
      for (final entry in entries) {
        if (count <= _maxCacheFiles && totalBytes <= _maxCacheBytes) break;
        try {
          await entry.file.delete();
          totalBytes -= entry.size;
          count--;
        } catch (_) {}
      }
    } catch (_) {
    } finally {
      _pruning = false;
    }
  }

  static Future<File?> getOrFetchFile(String url) async {
    final trimmed = url.trim();
    if (trimmed.isEmpty) return null;
    final uri = Uri.tryParse(trimmed);
    if (uri == null || !['http', 'https'].contains(uri.scheme)) return null;

    final dir = await _cacheDir();
    final key = _cacheKey(trimmed);
    final file = File('${dir.path}/$key.img');
    if (await file.exists()) {
      final stat = await file.stat();
      if (stat.size > 0 && stat.size <= _maxSingleImageBytes) {
        return file;
      }
      try {
        await file.delete();
      } catch (_) {}
    }

    return _inFlight.putIfAbsent(trimmed, () async {
      final tmpFile = File('${dir.path}/$key.tmp');
      try {
        final req = await _client.getUrl(uri);
        final res = await req.close().timeout(const Duration(seconds: 8));
        if (res.statusCode < 200 || res.statusCode >= 300) return null;
        if (res.contentLength > _maxSingleImageBytes) return null;
        final builder = BytesBuilder(copy: false);
        await for (final chunk in res) {
          builder.add(chunk);
          if (builder.length > _maxSingleImageBytes) return null;
        }
        final bytes = builder.takeBytes();
        if (bytes.isEmpty) return null;
        await tmpFile.writeAsBytes(bytes, flush: true);
        if (await tmpFile.exists()) {
          await tmpFile.rename(file.path);
        }
        unawaited(_pruneCacheIfNeeded(dir));
        return file;
      } catch (_) {
        try {
          if (await tmpFile.exists()) await tmpFile.delete();
        } catch (_) {}
        return null;
      } finally {
        _inFlight.remove(trimmed);
      }
    });
  }
}

class CachedAppImage extends StatefulWidget {
  final String imageUrl;
  final BoxFit fit;
  final int? cacheWidth;
  final int? cacheHeight;
  final Widget Function(BuildContext context)? fallbackBuilder;

  const CachedAppImage({
    super.key,
    required this.imageUrl,
    this.fit = BoxFit.cover,
    this.cacheWidth,
    this.cacheHeight,
    this.fallbackBuilder,
  });

  @override
  State<CachedAppImage> createState() => _CachedAppImageState();
}

class _CachedAppImageState extends State<CachedAppImage> {
  File? _cachedFile;
  bool _resolved = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant CachedAppImage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.imageUrl != widget.imageUrl) {
      _cachedFile = null;
      _resolved = false;
      _load();
    }
  }

  Future<void> _load() async {
    final file = await DiskImageCache.getOrFetchFile(widget.imageUrl);
    if (!mounted) return;
    setState(() {
      _cachedFile = file;
      _resolved = true;
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_cachedFile != null) {
      return LayoutBuilder(
        builder: (context, constraints) {
          final dpr = MediaQuery.maybeDevicePixelRatioOf(context) ?? 2.0;
          final int resolvedCacheWidth = widget.cacheWidth ??
              (constraints.hasBoundedWidth &&
                      constraints.maxWidth.isFinite &&
                      constraints.maxWidth > 0
                  ? (constraints.maxWidth * dpr).round().clamp(64, 1200)
                  : 900);
          return Image.file(
            _cachedFile!,
            fit: widget.fit,
            cacheWidth: widget.cacheHeight == null ? resolvedCacheWidth : null,
            cacheHeight: widget.cacheHeight,
            filterQuality: FilterQuality.medium,
            errorBuilder: (_, _, _) =>
                widget.fallbackBuilder?.call(context) ?? const SizedBox.shrink(),
          );
        },
      );
    }
    if (!_resolved) {
      return const ColoredBox(
        color: Color(0x0D000000),
        child: SizedBox.expand(),
      );
    }
    return widget.fallbackBuilder?.call(context) ?? const SizedBox.shrink();
  }
}
