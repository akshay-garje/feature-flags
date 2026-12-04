import { evaluate, type FlagClient, type FlagConfig } from '@flags/sdk';
import { PERSONAS, type ShopUser } from './users.ts';

const SHOP_FLAGS = [
  'free-shipping-banner',
  'pro-discount',
  'recommendations',
  'new-checkout',
];

// A flag that is on but hidden for this customer looks broken unless we say why.
function whyHidden(flag: FlagConfig, user: ShopUser): string {
  const rule = flag.rules.find(
    (r) => !evaluate({ ...flag, rollout: 100, rules: [r] }, user),
  );
  if (rule) {
    const target = `${rule.attribute} ${rule.op === 'in' ? 'is' : 'is not'} ${rule.values.join(' or ')}`;
    return `it targets ${target}, and ${user.name}'s ${rule.attribute} is ${user[rule.attribute] ?? 'not set'}`;
  }
  return `${user.name} is outside the ${flag.rollout}% rollout`;
}

const PRODUCTS = [
  { name: 'Canvas backpack', price: 64, tone: 'a' },
  { name: 'Desk lamp', price: 38, tone: 'b' },
  { name: 'Ceramic mug', price: 14, tone: 'c' },
];

const ALSO = [
  { name: 'Notebook', price: 9, tone: 'c' },
  { name: 'Wool socks', price: 12, tone: 'a' },
  { name: 'Phone stand', price: 19, tone: 'b' },
];

interface Props {
  client: FlagClient;
  user: ShopUser;
  onUser: (user: ShopUser) => void;
}

// The "customer" application. It knows nothing about the admin panel: it asks
// the SDK about four flag keys and renders accordingly.
export function Shop({ client, user, onUser }: Props) {
  const on = (key: string) => client.isEnabled(key, user);
  const discount = on('pro-discount');
  const price = (amount: number) =>
    discount ? Math.round(amount * 0.85) : amount;
  const hidden = client
    .all()
    .filter(
      (flag) => flag.enabled && SHOP_FLAGS.includes(flag.key) && !on(flag.key),
    );

  return (
    <div>
      <label className="viewing">
        Viewing as
        <select
          value={user.id}
          onChange={(event) =>
            onUser(PERSONAS.find((p) => p.id === event.target.value) ?? user)
          }
        >
          {PERSONAS.map((persona) => (
            <option key={persona.id} value={persona.id}>
              {persona.name} · {persona.country} · {persona.plan}
            </option>
          ))}
        </select>
      </label>

      <div className="browser">
        <div className="browser-bar">
          <i />
          <i />
          <i />
          <span>shop.example.com</span>
        </div>

        <div className="shop">
          {on('free-shipping-banner') && (
            <p className="banner">
              Free shipping on orders over $50
              <Tag flag="free-shipping-banner" />
            </p>
          )}

          <header className="shop-head">
            <strong>Northwind Goods</strong>
            <span>Hi, {user.name}</span>
          </header>

          <ul className="products">
            {PRODUCTS.map((product) => (
              <li key={product.name}>
                <div className={`thumb tone-${product.tone}`} />
                <span>{product.name}</span>
                <span className="price">
                  {discount && <s>${product.price}</s>} ${price(product.price)}
                </span>
              </li>
            ))}
          </ul>
          {discount && (
            <p className="note">
              Pro member price: 15% off <Tag flag="pro-discount" />
            </p>
          )}

          {on('recommendations') && (
            <div className="also">
              <h4>
                You may also like <Tag flag="recommendations" />
              </h4>
              <ul>
                {ALSO.map((product) => (
                  <li key={product.name}>
                    <div className={`thumb small tone-${product.tone}`} />
                    {product.name} · ${price(product.price)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {on('new-checkout') ? (
            <div className="checkout">
              <h4>
                Checkout <Tag flag="new-checkout" />
              </h4>
              <div className="fake-input">Email</div>
              <div className="fake-input">Card number</div>
              <button className="button wide">
                Pay ${price(64) + price(14)}
              </button>
            </div>
          ) : (
            <button className="button ghost wide">Go to cart (2 items)</button>
          )}
        </div>
      </div>

      {hidden.length > 0 && (
        <ul className="hidden-for">
          {hidden.map((flag) => (
            <li key={flag.key}>
              <code>{flag.key}</code> is on, but not for {user.name}:{' '}
              {whyHidden(flag, user)}.
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Tag({ flag }: { flag: string }) {
  return <code className="tag">{flag}</code>;
}
