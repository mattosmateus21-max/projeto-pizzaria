const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'conta.js'), 'utf8');
const helper = source.match(/function getRecentCustomerOrders\([^)]*\) \{[\s\S]*?\n\}/);
assert.ok(helper, 'Função de seleção dos pedidos recentes não encontrada.');

const context = {};
vm.runInNewContext(`${helper[0]}; this.getRecentCustomerOrders = getRecentCustomerOrders;`, context);

test('exibe somente os cinco pedidos mais recentes da conta autenticada', () => {
    const orders = {};
    for (let index = 0; index < 7; index++) {
        const key = `p_${String(index).padStart(18, '0')}`;
        orders[key] = {
            clienteUid: 'cliente-1',
            id: `#${index}`,
            timestamp: index
        };
    }
    orders['p_000000000000000100'] = {
        clienteUid: 'cliente-2',
        id: '#privado',
        timestamp: 100
    };
    orders['chave-invalida'] = {
        clienteUid: 'cliente-1',
        id: '#invalido',
        timestamp: 200
    };
    orders['p_000000000000000099'] = {
        clienteUid: 'cliente-1',
        id: '#sem-data',
        timestamp: '200'
    };

    const recent = context.getRecentCustomerOrders(orders, 'cliente-1');
    assert.equal(recent.length, 5);
    assert.equal(recent[0][1].id, '#6');
    assert.equal(recent[4][1].id, '#2');
    assert.ok(recent.every(([, order]) => order.clienteUid === 'cliente-1'));
});

test('regras de pedidos exigem filtro pelo cliente e indexam clienteUid', () => {
    const rules = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'database.rules.json'), 'utf8'));
    const ordersRules = rules.rules.pedidos;
    assert.match(ordersRules['.read'], /query\.orderByChild == 'clienteUid'/);
    assert.match(ordersRules['.read'], /query\.equalTo == auth\.uid/);
    assert.match(ordersRules['.read'], /auth\.token\.email_verified == true/);
    assert.deepEqual(ordersRules['.indexOn'], ['clienteUid']);
});
