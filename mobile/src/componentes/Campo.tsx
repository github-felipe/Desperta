import { forwardRef } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  View,
} from 'react-native';
import { ALVO, raio, tipografia, useTema } from '../tema';

interface CampoProps extends TextInputProps {
  rotulo: string;
  /** Texto de apoio permanente (não é erro). */
  ajuda?: string;
}

/**
 * Campo de formulário com rótulo, ajuda opcional e borda de controle acessível.
 * `ref` aponta para o `TextInput` (usado para focar o campo com erro).
 */
export const Campo = forwardRef<TextInputInstance, CampoProps>(function Campo(
  { rotulo, ajuda, editable = true, ...resto },
  ref,
) {
  const tema = useTema();

  return (
    <View style={styles.campo}>
      <Text style={[styles.rotulo, { color: tema.textoSecundario }]}>{rotulo}</Text>
      <TextInput
        ref={ref}
        accessibilityLabel={rotulo}
        style={[
          styles.entrada,
          {
            backgroundColor: editable ? tema.superficie : tema.superficieSecundaria,
            // bordaControle (>=3:1) e nao `borda` (1,2:1): e o unico limite visual
            // de um componente interativo, entao cai em WCAG 1.4.11.
            borderColor: editable ? tema.bordaControle : tema.borda,
            color: editable ? tema.texto : tema.textoSecundario,
          },
        ]}
        placeholderTextColor={tema.textoSecundario}
        editable={editable}
        {...resto}
      />
      {ajuda ? (
        <Text style={[styles.ajuda, { color: tema.textoSecundario }]}>{ajuda}</Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  campo: {
    marginBottom: 16,
  },
  rotulo: {
    fontSize: tipografia.apoio,
    fontWeight: '500',
    marginBottom: 6,
  },
  entrada: {
    borderWidth: 1,
    borderRadius: raio.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: tipografia.entrada,
    minHeight: ALVO,
  },
  ajuda: {
    fontSize: tipografia.micro,
    marginTop: 6,
  },
});
