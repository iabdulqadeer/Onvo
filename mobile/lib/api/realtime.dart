import 'dart:async';
import 'dart:convert';

import 'package:web_socket_channel/web_socket_channel.dart';

import 'client.dart';

class RealtimeEvent {
  const RealtimeEvent(this.type, this.data);
  final String type;
  final dynamic data;
}

/// Live updates from the API over a WebSocket. Reconnects with backoff and
/// emits a synthetic `connected` event after each (re)connect so screens can
/// refetch anything they missed.
class Realtime {
  Realtime(this.api, {this.enabled = true});

  final ApiClient api;
  final bool enabled;
  final _events = StreamController<RealtimeEvent>.broadcast();
  final _status = StreamController<bool>.broadcast();
  WebSocketChannel? _ch;
  StreamSubscription<dynamic>? _sub;
  Timer? _retry;
  Timer? _ping;
  int _attempt = 0;
  bool _running = false;
  bool connected = false;

  Stream<RealtimeEvent> get events => _events.stream;
  Stream<bool> get status => _status.stream;

  Stream<RealtimeEvent> on(Set<String> types) => events.where((e) => types.contains(e.type));

  void start() {
    if (!enabled || _running) return;
    _running = true;
    _connect();
  }

  void stop() {
    _running = false;
    _retry?.cancel();
    _teardown();
  }

  /// Reconnect with the current token, e.g. after signing in.
  void restart() {
    stop();
    start();
  }

  void _setConnected(bool v) {
    if (connected == v) return;
    connected = v;
    _status.add(v);
  }

  Future<void> _connect() async {
    if (!_running) return;
    final t = await api.tokens.read();
    final base = api.baseUrl.replaceFirst(RegExp('^http'), 'ws');
    final uri = Uri.parse('$base/ws${t == null ? '' : '?token=${Uri.encodeQueryComponent(t.accessToken)}'}');
    try {
      final ch = WebSocketChannel.connect(uri);
      _ch = ch;
      await ch.ready;
      _attempt = 0;
      _setConnected(true);
      _ping = Timer.periodic(const Duration(seconds: 25), (_) => ch.sink.add('{"type":"ping"}'));
      _sub = ch.stream.listen(
        (raw) {
          final m = jsonDecode('$raw') as Map;
          final type = '${m['type']}';
          if (type == 'hello') {
            _events.add(const RealtimeEvent('connected', null));
          } else {
            _events.add(RealtimeEvent(type, m['data']));
          }
        },
        onDone: () => _onClosed(ch.closeCode),
        onError: (_) => _onClosed(null),
      );
    } catch (_) {
      _onClosed(null);
    }
  }

  Future<void> _onClosed(int? code) async {
    _teardown();
    if (!_running) return;
    if (code == 4001) {
      // Access token expired: an authenticated call refreshes it.
      try {
        await api.get('/v1/me');
      } catch (_) {}
    }
    final delay = Duration(milliseconds: (500 * (1 << _attempt.clamp(0, 5))).clamp(500, 15000));
    _attempt++;
    _retry = Timer(delay, _connect);
  }

  void _teardown() {
    _ping?.cancel();
    _sub?.cancel();
    _ch?.sink.close();
    _ch = null;
    _setConnected(false);
  }
}
