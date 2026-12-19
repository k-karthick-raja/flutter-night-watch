import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class AuthService {
  static const String baseUrl = 'https://api.example.com/v1';
  static const String apiToken = String.fromEnvironment('API_TOKEN', defaultValue: '');

  Future<void> login(String email, String password) async {
    final uri = Uri.parse('$baseUrl/login');
    final response = await http.post(uri, body: {
      'email': email,
      'password': password,
    });

    // [Night Watch] Removed sensitive print statement

    if (response.statusCode == 200) {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('auth_token', apiToken);
    }
  }
}
