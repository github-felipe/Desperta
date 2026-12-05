import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { entrar, registrar } from '../api/auth';
import { Botao } from '../componentes/Botao';
import { Campo } from '../componentes/Campo';
import { mensagemDe } from '../servicos/http';
import { useTema } from '../tema';
import { Sessao } from '../tipos';

interface TelaLoginProps {
  aoEntrar: (sessao: Sessao) => Promise<void>;
}

export function TelaLogin({ aoEntrar }: TelaLoginProps) {
  const tema = useTema();
  const [modoCadastro, setModoCadastro] = useState(false);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  async function enviar() {
    if (modoCadastro && nome.trim().length < 2) {
      setErro('Informe seu nome (mínimo 2 letras).');
      return;
    }
    if (!email.trim() || !senha) {
      setErro('Informe e-mail e senha.');
      return;
    }

    setCarregando(true);
    setErro('');
    try {
      const sessao = modoCadastro
        ? await registrar(nome.trim(), email.trim(), senha)
        : await entrar(email.trim(), senha);
      await aoEntrar(sessao);
    } catch (e) {
      setErro(mensagemDe(e));
    } finally {
      setCarregando(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={[styles.tela, { backgroundColor: tema.fundo }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.conteudo}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.marcaLinha}>
          <View style={[styles.pontoExten, { borderColor: tema.acento }]}>
            <View style={[styles.pontoInterno, { backgroundColor: tema.acento }]} />
          </View>
          <Text style={[styles.marca, { color: tema.texto }]}>Desperta</Text>
        </View>

        <Text style={[styles.titulo, { color: tema.texto }]}>
          {modoCadastro ? 'Criar conta' : 'Entrar'}
        </Text>
        <Text style={[styles.subtitulo, { color: tema.textoSecundario }]}>
          Sincronize seus despertadores e desafios na nuvem.
        </Text>

        {modoCadastro ? (
          <Campo
            rotulo="Nome"
            value={nome}
            onChangeText={setNome}
            placeholder="Seu nome"
          />
        ) : null}

        <Campo
          rotulo="E-mail"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          placeholder="voce@exemplo.com"
        />

        <Campo
          rotulo="Senha"
          value={senha}
          onChangeText={setSenha}
          secureTextEntry
          placeholder="Mínimo 6 caracteres"
        />

        {erro ? (
          <Text
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            style={[styles.erro, { color: tema.perigoTexto }]}
          >
            {erro}
          </Text>
        ) : null}

        <View style={styles.espacoBotao}>
          <Botao
            rotulo={modoCadastro ? 'Cadastrar e entrar' : 'Continuar'}
            aoTocar={enviar}
            carregando={carregando}
          />
        </View>

        <Pressable
          onPress={() => {
            setModoCadastro(!modoCadastro);
            setErro('');
          }}
          style={styles.alternar}
        >
          <Text style={[styles.alternarTexto, { color: tema.textoSecundario }]}>
            {modoCadastro
              ? 'Já tem uma conta? Entrar'
              : 'Não tem conta? Criar uma agora'}
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  tela: { flex: 1 },
  conteudo: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  marcaLinha: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 28,
  },
  pontoExten: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pontoInterno: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  marca: {
    fontSize: 20,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  titulo: {
    fontSize: 26,
    fontWeight: '600',
    letterSpacing: -0.4,
  },
  subtitulo: {
    fontSize: 14,
    marginTop: 6,
    marginBottom: 24,
    lineHeight: 20,
  },
  erro: {
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 12,
  },
  espacoBotao: {
    marginTop: 4,
  },
  alternar: {
    marginTop: 22,
    alignItems: 'center',
  },
  alternarTexto: {
    fontSize: 14,
  },
});
