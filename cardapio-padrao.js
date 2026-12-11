// Cardápio inicial, usado quando o banco ainda está vazio.
window.CARDAPIO_PADRAO = {
  config: {
    nome: 'Casa do Sorvete',
    instagram: 'casadosorvete',
    whatsapp: '',
    endereco: '',
    horario: '',
    aviso: '',
  },
  categorias: [
    { id: 'potes', nome: 'Potes' },
    { id: 'picolés', nome: 'Picolés' },
    { id: 'combos', nome: 'Combos' },
    { id: 'bebidas', nome: 'Bebidas' },
  ],
  itens: [
    { id: 'pote-1l', nome: 'Pote 1 Litro', descricao: 'Escolha até 2 sabores no pedido.', preco: 0, categoria: 'potes', disponivel: true, destaque: true,
      tamanhos: [{ nome: '1 Litro', preco: 42 }, { nome: '2 Litros', preco: 78 }] },
    { id: 'pote-500ml', nome: 'Pote 500 ml', descricao: 'Ideal para duas pessoas.', preco: 26, categoria: 'potes', disponivel: true, destaque: false, tamanhos: [] },
    { id: 'picole-frutas', nome: 'Picolé de frutas', descricao: 'Frutas da estação, sem lactose.', preco: 8, categoria: 'picolés', disponivel: true, destaque: false, tamanhos: [] },
    { id: 'picole-creme', nome: 'Picolé de creme', descricao: 'Clássico, com cobertura de chocolate.', preco: 9, categoria: 'picolés', disponivel: true, destaque: false, tamanhos: [] },
    { id: 'combo-familia', nome: 'Combo Família', descricao: '2 potes de 1 litro e 4 picolés.', preco: 110, categoria: 'combos', disponivel: true, destaque: true, tamanhos: [] },
    { id: 'milkshake', nome: 'Milkshake 400 ml', descricao: 'Sorvete de chocolate ou morango.', preco: 22, categoria: 'bebidas', disponivel: true, destaque: false, tamanhos: [] },
  ],
}
