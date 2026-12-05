import { useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { mensagemDe } from '../servicos/http';
import { useTema } from '../tema';
import { Botao } from './Botao';

interface ConfirmarExclusaoProps {
  tituloAlarme: string;
  aoConfirmar: () => Promise<void>;
  aoCancelar: () => void;
}

export function ConfirmarExclusao({
  tituloAlarme,
  aoConfirmar,
  aoCancelar,
}: ConfirmarExclusaoProps) {
  const tema = useTema();
  const [removendo, setRemovendo] = useState(false);
  const [erro, setErro] = useState('');

  async function confirmar() {
    setRemovendo(true);
    setErro('');
    try {
      await aoConfirmar();
    } catch (e) {
      setErro(mensagemDe(e));
      setRemovendo(false);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={aoCancelar}>
      <View style={[styles.fundo, { backgroundColor: tema.scrim }]}>
        <View
          accessibilityViewIsModal
          importantForAccessibility="yes"
          style={[
            styles.caixa,
            { backgroundColor: tema.superficie, borderColor: tema.borda },
          ]}
        >
          <Text accessibilityRole="header" style={[styles.titulo, { color: tema.texto }]}>
            Excluir alarme?
          </Text>
          <Text style={[styles.texto, { color: tema.textoSecundario }]}>
            O despertador {tituloAlarme} será removido da sua conta e cancelado neste aparelho.
          </Text>

          {erro ? (
            <Text
              accessibilityLiveRegion="polite"
              accessibilityRole="alert"
              style={[styles.erro, { color: tema.perigoTexto }]}
            >
              {erro}
            </Text>
          ) : null}

          <View style={styles.botoes}>
            <View style={styles.botao}>
              <Botao rotulo="Cancelar" variante="secundario" aoTocar={aoCancelar} />
            </View>
            <View style={styles.botao}>
              <Botao
                rotulo="Excluir"
                variante="perigo"
                aoTocar={confirmar}
                carregando={removendo}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fundo: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    padding: 24,
  },
  caixa: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
  },
  titulo: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 8,
  },
  texto: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 18,
  },
  erro: {
    fontSize: 13,
    marginBottom: 12,
  },
  botoes: {
    flexDirection: 'row',
    gap: 10,
  },
  botao: {
    flex: 1,
  },
});
