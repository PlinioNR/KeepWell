# KeepWell — app Flutter

App Android do KeepWell. A documentação completa (funcionalidades, como correr, estrutura e regras do código) está no [README principal](../README.md).

Arranque rápido, dentro desta pasta:

```bash
flutter pub get
flutter run
```

Para testar no Chrome, inicia a API na pasta `api` com `npm run dev`.
Na pasta `app`, executa:

```powershell
flutter run -d chrome --web-hostname localhost --web-port 8080
```

A app Web usa `http://localhost:3000`. A API aceita as portas HTTP locais
do Flutter, por isso `flutter run -d chrome` também funciona com porta aleatória. No Chrome, seleciona a fotografia de um ficheiro.

## Telemóvel Android real

O emulador usa `http://10.0.2.2:3000`. Num telemóvel, a app precisa do IP
do PC na rede Wi-Fi, passado no arranque com `API_URL`:

```powershell
flutter run --dart-define=API_URL=http://192.168.1.50:3000
```

Troca o IP pelo que aparece em `ipconfig` (adaptador Wi-Fi). O telemóvel e o
PC têm de estar na mesma rede, e a Firewall do Windows tem de deixar entrar
ligações na porta 3000. Para confirmar, abre `http://IP_DO_PC:3000/health`
no navegador do telemóvel antes de abrir a app.

## Integração com casas

O backend usa houseId e houseRole (owner, manager, member). A app deve consultar
/auth/me depois de entrar, sair ou mudar de casa, e atualizar os dados apresentados.
Os ecrãs de gestão de categorias deram lugar à casa e às dicas. Apenas owner e
manager gerem cuidados e dicas. O membro pode criar, editar e eliminar os objetos da casa e gerir as fotos.
As dicas usam objectId em vez de categoryId e aceitam videoUrl opcional. O contrato está no [README da API](../api/README.md).

Os ecrãs foram validados com as três contas de demonstração a 09/12/2026
(ver o [diário técnico](../docs/diario-tecnico.md)).
