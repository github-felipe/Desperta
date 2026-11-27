package auth

import "golang.org/x/crypto/bcrypt"

// GerarHashSenha cria um hash bcrypt seguro para armazenar no banco.
func GerarHashSenha(senha string) (string, error) {
	bytes, err := bcrypt.GenerateFromPassword([]byte(senha), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(bytes), nil
}

// VerificarSenha compara a senha em texto plano com o hash salvo.
func VerificarSenha(hash, senha string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(senha)) == nil
}
