// Funções desligadas no build. Para religar: true e build novo.

// Clube de benefícios (ofertas, parceiros, resgates e economia): sem parceiros
// por enquanto. Desligado, some a aba Benefícios, os blocos do clube no Início
// e o histórico de resgates no Perfil.
export const CLUBE_ATIVO: boolean = false;

// Leitura de foto pela IA (painel, cupom, comprovante): o botão "Ler a foto"
// some das telas da jornada. O chat e o resumo narrado seguem ligados
// (ADR-0010 §9).
export const LEITURA_FOTO_ATIVA: boolean = false;
