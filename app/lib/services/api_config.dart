import 'package:flutter/foundation.dart';

/// Endereço da API do KeepWell.
///
/// No emulador Android, "10.0.2.2" é o endereço do computador onde o
/// emulador corre (o "localhost" do PC). A porta 3000 é a da API.
///
/// Para testar num telemóvel real, passa-se o IP do PC na rede Wi-Fi
/// no arranque, sem mudar o código:
///   flutter run --dart-define=API_URL=http://192.168.1.50:3000
/// O telemóvel e o PC têm de estar na mesma rede.
const String apiBaseUrl = String.fromEnvironment(
  'API_URL',
  // Sem API_URL: Chrome usa o próprio PC e o emulador usa 10.0.2.2.
  defaultValue: kIsWeb ? 'http://localhost:3000' : 'http://10.0.2.2:3000',
);
