/**
 * Brindes por faixa de valor (ver snippets/cart-gift-tiers.liquid).
 * - Faixa atingida sem brinde no carrinho: adiciona sozinho a primeira cor em estoque.
 * - Clique numa cor: troca o brinde do carrinho por essa cor (1 unidade, propriedade "Brinde").
 * - Ao renderizar: remove brindes que não valem mais (faixa mudou, cor indisponível,
 *   mais de um brinde) e força quantidade 1.
 */
if (!customElements.get('cart-gift-tiers')) {
  class CartGiftTiers extends HTMLElement {
    connectedCallback() {
      this.giftLines = (this.dataset.giftLines || '')
        .split(';')
        .filter(Boolean)
        .map((entry) => {
          const [key, variantId, quantity] = entry.split('|');
          return { key, variantId, quantity: parseInt(quantity, 10) };
        });

      const allowedEl = this.querySelector('[data-allowed-ids]');
      this.allowedIds = (allowedEl ? allowedEl.dataset.allowedIds : '').split(',').filter(Boolean);

      this.querySelectorAll('[data-variant-id]').forEach((button) => {
        button.addEventListener('click', () => this.choose(button.dataset.variantId));
      });

      this.reconcile();
    }

    reconcile() {
      const updates = {};
      let kept = false;

      this.giftLines.forEach((line) => {
        if (!kept && this.allowedIds.includes(line.variantId)) {
          kept = true;
          if (line.quantity !== 1) updates[line.key] = 1;
        } else {
          updates[line.key] = 0;
        }
      });

      // Faixa atingida e nenhum brinde válido no carrinho: adiciona a primeira cor em estoque.
      const autoAdd = !kept && this.allowedIds.length > 0 ? this.allowedIds[0] : null;

      if (Object.keys(updates).length === 0 && !autoAdd) return;
      // Carrinho lateral e página do carrinho podem renderizar o snippet ao mesmo tempo.
      if (window.__cartGiftBusy) return;
      this.run(async () => {
        if (Object.keys(updates).length) {
          await this.post(theme.routes.cart_update_url, { updates });
        }
        if (autoAdd) await this.addGift(autoAdd);
      });
    }

    addGift(variantId) {
      return this.post(theme.routes.cart_add_url, {
        items: [{ id: Number(variantId), quantity: 1, properties: { Brinde: this.dataset.tier || 'Sim' } }]
      });
    }

    choose(variantId) {
      if (window.__cartGiftBusy) return;
      const current = this.giftLines.find((line) => line.variantId === variantId && line.quantity === 1);
      if (current && this.giftLines.length === 1) return;

      this.querySelectorAll('[data-variant-id]').forEach((button) => (button.disabled = true));

      const removals = {};
      this.giftLines.forEach((line) => (removals[line.key] = 0));

      this.run(async () => {
        if (Object.keys(removals).length) {
          await this.post(theme.routes.cart_update_url, { updates: removals });
        }
        await this.addGift(variantId);
      });
    }

    async run(work) {
      window.__cartGiftBusy = true;
      try {
        await work();
        await this.refresh();
      } catch (error) {
        console.error('[cart-gift]', error);
      } finally {
        window.__cartGiftBusy = false;
      }
    }

    async refresh() {
      // Na página /cart o <cart-items> do tema não tem data-section-id e não se redesenha sozinho.
      if (this.closest('main-cart')) {
        window.location.reload();
        return;
      }

      const sections = [];
      document.documentElement.dispatchEvent(new CustomEvent('cart:bundled-sections', { bubbles: true, detail: { sections } }));
      const cart = await this.post(theme.routes.cart_update_url, { updates: {}, sections });
      theme.pubsub.publish(theme.pubsub.PUB_SUB_EVENTS.cartUpdate, { source: 'cart-gift', cart });
    }

    async post(url, payload) {
      const response = await fetch(`${url}.js`, {
        ...theme.utils.fetchConfig(),
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.description || data.message || response.statusText);
      return data;
    }
  }

  customElements.define('cart-gift-tiers', CartGiftTiers);
}
