import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../models/care.dart';
import '../models/user_object.dart';
import '../services/api_exception.dart';
import '../services/care_service.dart';
import '../theme/app_spacing.dart';
import '../utils/date_format.dart';
import '../utils/validators.dart';
import '../widgets/app_text_field.dart';

/// Ecrã 11 Add Care: formulário para criar ou editar um cuidado (tarefa).
///
/// Para criar: recebe os objetos que se podem escolher e, opcionalmente,
/// o que vem já escolhido (ao abrir a partir do Detalhe do objeto).
/// Para editar: recebe o [care]; o objeto fica fixo (a API não deixa
/// mudá-lo) e aparece o caixote para eliminar.
/// Ao terminar, fecha e devolve a mensagem a mostrar na lista.
class AddCareScreen extends StatefulWidget {
  const AddCareScreen({
    super.key,
    this.objects = const [],
    this.objectId,
    this.care,
  });

  final List<UserObject> objects;

  /// Id do objeto já escolhido, ou null.
  final String? objectId;

  /// Cuidado a editar, ou null para criar um novo.
  final Care? care;

  @override
  State<AddCareScreen> createState() => _AddCareScreenState();
}

class _AddCareScreenState extends State<AddCareScreen> {
  final _formKey = GlobalKey<FormState>();
  final _careService = CareService();

  // Em modo editar, os campos começam com os valores do cuidado.
  late final _titleController = TextEditingController(text: widget.care?.title);
  late final _dateController = TextEditingController(
    text: widget.care == null ? null : formatApiDate(widget.care!.dueOn),
  );

  // Até quantos anos para a frente se pode marcar um cuidado.
  static const _maxYearsAhead = 5;

  late String? _objectId = widget.care?.objectId ?? widget.objectId;
  // DateTime.parse lê a data 'AAAA-MM-DD' que vem da API.
  late DateTime? _dueOn = widget.care == null
      ? null
      : DateTime.parse(widget.care!.dueOn);
  bool _isLoading = false;

  bool get _isEditing => widget.care != null;

  @override
  void dispose() {
    _titleController.dispose();
    _dateController.dispose();
    super.dispose();
  }

  /// Abre o calendário para escolher a data prevista.
  Future<void> _pickDate() async {
    final today = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _dueOn ?? today,
      // Pode ser uma data passada (cuidado em atraso) ou futura.
      firstDate: DateTime(today.year - 1),
      lastDate: DateTime(today.year + _maxYearsAhead),
    );
    if (picked == null) return;

    setState(() {
      _dueOn = picked;
      _dateController.text = formatDateForDisplay(picked);
    });
  }

  /// Faz um pedido à API; se correr bem, fecha com [message].
  Future<void> _run(Future<void> Function() action, String message) async {
    setState(() => _isLoading = true);
    try {
      await action();
      if (mounted) Navigator.pop(context, message);
    } on ApiException catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(error.message)));
      setState(() => _isLoading = false);
    }
  }

  /// Corre quando se carrega em "Guardar cuidado": cria ou altera.
  void _save() {
    if (!_formKey.currentState!.validate()) return;
    final title = _titleController.text.trim();
    final dueOn = formatDateForApi(_dueOn!);
    if (_isEditing) {
      _run(
        () => _careService.updateCare(
          id: widget.care!.id,
          title: title,
          dueOn: dueOn,
        ),
        'Cuidado alterado.',
      );
    } else {
      _run(
        () => _careService.createCare(
          objectId: _objectId!,
          title: title,
          dueOn: dueOn,
        ),
        'Cuidado adicionado.',
      );
    }
  }

  /// Pergunta se quer mesmo eliminar e, se sim, pede à API.
  Future<void> _delete() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Eliminar cuidado?'),
        content: Text('"${widget.care!.title}" vai ser eliminado.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('CANCELAR'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('ELIMINAR'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    _run(() => _careService.deleteCare(widget.care!.id), 'Cuidado eliminado.');
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final care = widget.care;

    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(LucideIcons.chevronLeft),
          tooltip: 'Voltar',
          onPressed: () => Navigator.pop(context),
        ),
        title: Text(_isEditing ? 'Editar cuidado' : 'Novo cuidado'),
        actions: [
          // O caixote só aparece ao editar.
          if (_isEditing)
            IconButton(
              icon: const Icon(LucideIcons.trash2),
              tooltip: 'Eliminar cuidado',
              onPressed: _isLoading ? null : _delete,
            ),
        ],
      ),
      body: SafeArea(
        child: Form(
          key: _formKey,
          child: Column(
            children: [
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  children: [
                    Text('Objeto', style: text.labelMedium),
                    const SizedBox(height: AppSpacing.sm),
                    DropdownButtonFormField<String>(
                      initialValue: _objectId,
                      hint: const Text('Escolha um objeto'),
                      icon: const Icon(LucideIcons.chevronDown, size: 16),
                      items: [
                        // Ao editar só há uma opção: o objeto do cuidado.
                        if (care != null)
                          DropdownMenuItem(
                            value: care.objectId,
                            child: Text(care.objectName),
                          )
                        else
                          for (final object in widget.objects)
                            DropdownMenuItem(
                              value: object.id,
                              child: Text(object.name),
                            ),
                      ],
                      // null desativa a escolha (ao editar não se muda).
                      onChanged: _isEditing
                          ? null
                          : (value) => setState(() => _objectId = value),
                      validator: (value) =>
                          value == null ? 'Escolha um objeto.' : null,
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    AppTextField(
                      label: 'Tarefa',
                      hint: 'Ex.: Limpar o filtro',
                      controller: _titleController,
                      validator: validateCareTitle,
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    // Toca-se para abrir o calendário (readOnly + onTap).
                    Text('Data', style: text.labelMedium),
                    const SizedBox(height: AppSpacing.sm),
                    TextFormField(
                      controller: _dateController,
                      readOnly: true,
                      onTap: _pickDate,
                      decoration: const InputDecoration(
                        hintText: 'dd/mm/aaaa',
                        suffixIcon: Icon(LucideIcons.calendar, size: 20),
                      ),
                      validator: (value) =>
                          _dueOn == null ? 'Escolha a data.' : null,
                    ),
                  ],
                ),
              ),
              // Botão fixo em baixo, como no Figma.
              Padding(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: FilledButton(
                  onPressed: _isLoading ? null : _save,
                  child: _isLoading
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('GUARDAR CUIDADO'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
