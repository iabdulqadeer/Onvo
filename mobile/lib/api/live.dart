import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../theme/app_colors.dart';
import '../theme/app_text.dart';
import '../widgets/buttons.dart';
import 'client.dart';
import 'session.dart';

/// Loads data from the API and reloads it whenever one of [events] arrives
/// on the live feed (debounced), or after the feed reconnects.
class LiveQuery<T> extends StatefulWidget {
  const LiveQuery({super.key, required this.load, required this.builder, this.events = const {}, this.loading});

  final Future<T> Function(ApiClient api) load;
  final Widget Function(BuildContext context, T data, Future<void> Function() reload) builder;
  final Set<String> events;
  final Widget? loading;

  @override
  State<LiveQuery<T>> createState() => _LiveQueryState<T>();
}

class _LiveQueryState<T> extends State<LiveQuery<T>> {
  T? _data;
  Object? _error;
  bool _loading = true;
  StreamSubscription<dynamic>? _sub;
  Timer? _debounce;
  int _seq = 0;
  Session? _session;
  String? _profileId;

  // Customer data belongs to the selected profile: reload when it changes.
  void _onSession() {
    final id = _session?.profileId;
    if (id != _profileId) {
      _profileId = id;
      reload();
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_sub == null) {
      final s = Session.read(context);
      _session = s..addListener(_onSession);
      _profileId = s.profileId;
      _sub = s.realtime.on({...widget.events, if (widget.events.isNotEmpty) 'connected'}).listen((_) {
        _debounce?.cancel();
        _debounce = Timer(const Duration(milliseconds: 250), reload);
      });
      reload();
    }
  }

  @override
  void didUpdateWidget(covariant LiveQuery<T> old) {
    super.didUpdateWidget(old);
    // A new loader (e.g. a different filter) means new data.
    if (old.key != widget.key) reload();
  }

  Future<void> reload() async {
    final n = ++_seq;
    try {
      final d = await widget.load(Session.read(context).api);
      if (!mounted || n != _seq) return;
      setState(() {
        _data = d;
        _error = null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted || n != _seq) return;
      setState(() {
        _error = e;
        _loading = false;
      });
    }
  }

  @override
  void dispose() {
    _session?.removeListener(_onSession);
    _sub?.cancel();
    _debounce?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_data != null) return widget.builder(context, _data as T, reload);
    if (_loading) return widget.loading ?? const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator(color: AppColors.accent)));
    return ErrorPanel(error: _error, onRetry: reload);
  }
}

class ErrorPanel extends StatelessWidget {
  const ErrorPanel({super.key, required this.error, this.onRetry});

  final Object? error;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ErrorBanner(error),
          if (onRetry != null) ...[
            const SizedBox(height: 12),
            AppButton(label: 'Try again', height: 46, fontSize: 15, variant: AppButtonVariant.outline, onPressed: onRetry),
          ],
        ],
      ),
    );
  }
}

/// Red inline message for a failed action. Renders nothing for null.
class ErrorBanner extends StatelessWidget {
  const ErrorBanner(this.error, {super.key});

  final Object? error;

  @override
  Widget build(BuildContext context) {
    if (error == null) return const SizedBox.shrink();
    return Semantics(
      liveRegion: true,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: AppColors.dangerBg,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: AppColors.dangerLine),
        ),
        child: Text(errorText(error), style: AppText.body(14, color: AppColors.dangerFg, height: 1.4)),
      ),
    );
  }
}

/// Runs an async action with a busy flag and an error, for buttons.
mixin Busy<W extends StatefulWidget> on State<W> {
  bool busy = false;
  Object? error;

  Future<R?> run<R>(Future<R> Function() fn) async {
    if (busy) return null;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      return await fn();
    } catch (e) {
      if (mounted) setState(() => error = e);
      return null;
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }
}
