const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'javascript', 'script.js'), 'utf8');
const initializer = source.match(/function initAvailableCoupons\(\) \{[\s\S]*?\n\}/);
assert.ok(initializer, 'Inicializador de cupons não encontrado.');

function createFixture(copy = async () => {}, mode = 'copy') {
    class Element {
        constructor() {
            this.children = [];
            this.hidden = false;
            this.textContent = '';
            this.listeners = {};
            this.dataset = {};
        }
        append(...children) { this.children.push(...children); }
        replaceChildren(...children) { this.children = children; }
        setAttribute() {}
        addEventListener(type, handler) { this.listeners[type] = handler; }
        dispatchEvent(event) { this.listeners[event.type]?.(event); }
        click() { this.listeners.click?.(); }
    }

    const section = new Element();
    section.dataset.couponMode = mode;
    const list = new Element();
    const feedback = new Element();
    const count = new Element();
    const couponInput = new Element();
    const couponButton = new Element();
    const elements = {
        availableCoupons: section,
        availableCouponsList: list,
        availableCouponsFeedback: feedback,
        availableCouponsCount: count,
        couponInput,
        applyCouponButton: couponButton
    };
    let update;
    let fail;
    let tick;
    let now = new Date(2026, 11, 21, 12);
    class FakeDate extends Date {
        constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
    }
    const context = {
        document: { getElementById: id => elements[id], createElement: () => new Element() },
        window: { setInterval: callback => { tick = callback; } },
        navigator: { clipboard: { writeText: copy } },
        Event: class { constructor(type) { this.type = type; } },
        console: { error() {} },
        db: {},
        ref: (_, name) => name,
        onValue: (_, next, error) => { update = next; fail = error; },
        formatPrice: value => value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        Date: FakeDate
    };
    vm.runInNewContext(`${initializer[0]}\ninitAvailableCoupons();`, context);
    return {
        section, list, feedback, count, couponInput, couponButton,
        update: value => update({ val: () => value }),
        fail: () => fail(new Error('falha simulada')),
        changeDate: value => { now = value; tick(); }
    };
}

test('exibe apenas cupons válidos e atualiza quando são desativados', () => {
    const fixture = createFixture();
    fixture.update({
        ATIVO: { tipo: 'percentual', valor: 10, pedidoMinimo: 30, validade: '2026-12-21' },
        FIXO: { tipo: 'fixo', valor: 5, ativo: true },
        VENCIDO: { tipo: 'fixo', valor: 5, validade: '2026-12-20' },
        INATIVO: { tipo: 'fixo', valor: 5, ativo: false },
        INVALIDO: { tipo: 'percentual', valor: 101 }
    });

    assert.equal(fixture.section.hidden, false);
    assert.equal(fixture.count.textContent, '2 ofertas');
    assert.deepEqual(fixture.list.children.map(card => card.children[1].textContent), ['ATIVO', 'FIXO']);
    assert.match(fixture.list.children[0].children[2].textContent, /30,00.*21\/12\/2026/);

    fixture.update({ ATIVO: { tipo: 'fixo', valor: 5, ativo: false } });
    assert.equal(fixture.section.hidden, true);
    assert.equal(fixture.list.children.length, 0);
});

test('seleciona cupom no checkout e reutiliza a validação existente', async () => {
    const fixture = createFixture(undefined, 'apply');
    let inputEvents = 0;
    let applied = 0;
    fixture.couponInput.addEventListener('input', () => inputEvents++);
    fixture.couponButton.addEventListener('click', () => applied++);
    fixture.update({ PROMO10: { tipo: 'percentual', valor: 10 } });
    await fixture.list.children[0].children[3].listeners.click();
    assert.equal(fixture.couponInput.value, 'PROMO10');
    assert.equal(inputEvents, 1);
    assert.equal(applied, 1);
    fixture.couponButton.disabled = true;
    await fixture.list.children[0].children[3].listeners.click();
    assert.equal(applied, 1);
    assert.match(fixture.feedback.textContent, /Aguarde/);
});

test('retira cupom expirado após mudança de dia', () => {
    const fixture = createFixture();
    fixture.update({ HOJE: { tipo: 'fixo', valor: 5, validade: '2026-12-21' } });
    assert.equal(fixture.section.hidden, false);
    assert.equal(fixture.count.textContent, '1 oferta');
    fixture.changeDate(new Date(2026, 11, 22));
    assert.equal(fixture.section.hidden, true);
});

test('copia o código selecionado e informa como utilizá-lo', async () => {
    let copied;
    const fixture = createFixture(async code => { copied = code; });
    fixture.update({ PROMO10: { tipo: 'percentual', valor: 10 } });
    await fixture.list.children[0].children[3].listeners.click();
    assert.equal(copied, 'PROMO10');
    assert.match(fixture.feedback.textContent, /PROMO10 copiado/);
});

test('informa falha de cópia e de leitura sem exibir cupons antigos', async () => {
    const fixture = createFixture(async () => { throw new Error('área de transferência indisponível'); });
    fixture.update({ COPIAR: { tipo: 'fixo', valor: 5 } });
    await fixture.list.children[0].children[3].listeners.click();
    assert.match(fixture.feedback.textContent, /COPIAR manualmente/);

    fixture.fail();
    assert.equal(fixture.section.hidden, false);
    assert.equal(fixture.list.children.length, 0);
    assert.equal(fixture.count.textContent, 'Indisponível no momento');
    assert.match(fixture.feedback.textContent, /Não foi possível carregar/);
});
