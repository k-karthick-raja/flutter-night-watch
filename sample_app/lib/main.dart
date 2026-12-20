import 'package:flutter/material.dart';
import 'services/auth_service.dart';

void main() {
  runApp(const SampleApp());
}

class SampleApp extends StatelessWidget {
  const SampleApp({super.key});

  @override
  Widget build(BuildContext context) {
    // TODO: Add proper dark theme and routing configuration.
    return MaterialApp(
      title: 'Sample Night Watch App',
      theme: ThemeData(
        primarySwatch: Colors.blue,
        accentColor: Colors.amber,
      ),
      home: const HomeScreen(),
    );
  }
}

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final authService = AuthService();

    return Scaffold(
      appBar: AppBar(title: const Text('Night Watch Demo')),
      body: Center(
        child: RaisedButton(
          onPressed: () async {
            // Replaced print() with a safe comment
            await authService.login('demo@example.com', 'demo-pass');
          },
          child: const Text('Sign In'),
        ),
      ),
    );
  }
}
