from django.core.exceptions import ValidationError


class LetrasYNumerosValidator:
    """RNF_04 (EA1): la contraseña debe incluir letras y números."""

    def validate(self, password, user=None):
        if not (any(c.isalpha() for c in password) and any(c.isdigit() for c in password)):
            raise ValidationError('La contraseña debe incluir letras y números.', code='password_sin_letras_y_numeros')

    def get_help_text(self):
        return 'La contraseña debe incluir letras y números.'
