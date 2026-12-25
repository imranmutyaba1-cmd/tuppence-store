# Tuppence store

An online shop that lists products from other stores, adds your margin, and takes orders.
Needs Node 20 or newer. There is nothing to install.

    ADMIN_PASSWORD=choose-one npm start

- Shop: http://localhost:3000
- Admin: http://localhost:3000/admin (user `admin`): profit settings, orders, suppliers

## Prices
Price = your cost plus the markup (or the minimum profit, if larger), raised to cover the payment fee, then rounded up.
Starting values are in `config.json`. Once you save prices in the admin page, those are used instead (`data/pricing.json`).

## Currencies
Shoppers pick from about 160 currencies. Rates update daily and prices are rounded up. Keep the credit link in the
footer: the rate service requires it. `topCurrencies` in `config.json` sets which come first.
If rates cannot be fetched for four days, the shop goes back to its own currency only.

## Real products from CJ Dropshipping
1. Open a free account at https://www.cjdropshipping.com, install the "API" app under Apps, then add a key of type "API Key".
2. Set it as the environment variable `CJ_API_KEY` where the shop is hosted. Never put it in a file here.
3. The sample products are replaced at the next start. Choose what to sell under `searches` in `config.json`.

CJ's delivery charge is extra and depends on the country. Products with sizes or colours are listed once, at the highest price;
agree the choice with the customer.

## Other suppliers
Add an entry to `suppliers` in `config.json` and set `"enabled": true`, then restart.

| type | source |
|---|---|
| `csv` | a price list, as a file in this folder or a web address |
| `json` | a product API; `list` says where the array is, `map` which field is which |
| `shopify` | the address of a Shopify store |

`currency` is the supplier's currency. Get each store's permission to resell its products and use its photos.

## Orders
An order is saved as "awaiting payment". The admin page shows the customer, what to buy, and a link to buy it.
You collect payment and place the supplier order yourself. Online payment is not connected.
Delivery cost is not included in the total.

## Going live
On Render: sign in at https://render.com with GitHub, then open
https://render.com/deploy?repo=https://github.com/imranmutyaba1-cmd/tuppence-store and choose Deploy.
`render.yaml` holds the settings. The admin password is generated for you, under Environment in the service's page.

Ordering is off until you set `"acceptOrders": true` in `config.json`. Do that only once you have real suppliers
and storage that is kept; on the free plan, saved orders are lost whenever the shop restarts.

Elsewhere: Host it somewhere that runs Node and keeps the `data/` folder (or set `DATA_DIR` to one that is kept), and serve it over HTTPS. `data/` holds customer details.

`npm test` runs the checks. `npm run preview` builds a shop front with no server in `preview/`.
