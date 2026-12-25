# Tuppence store

An online shop that lists products from other stores, adds your margin, and takes orders.
Needs Node 20 or newer. There is nothing to install.

    ADMIN_PASSWORD=choose-one npm start

- Shop: http://localhost:3000
- Admin: http://localhost:3000/admin (user `admin`): profit settings, orders, suppliers

## Prices
Price = your cost plus the markup (or the minimum profit, if larger), raised to cover the payment fee, then rounded up.
Starting values are in `config.json`. Once you save prices in the admin page, those are used instead (`data/pricing.json`).

## Adding a supplier
Add an entry to `suppliers` in `config.json` and set `"enabled": true`, then restart.

| type | source |
|---|---|
| `csv` | a price list, as a file in this folder or a web address |
| `json` | a product API; `list` says where the array is, `map` which field is which |
| `shopify` | the address of a Shopify store |

`exchangeRate` converts the supplier's currency to yours. Turn off the `sample` supplier when you add a real one.
Get each store's permission to resell its products and use its photos.

## Orders
An order is saved as "awaiting payment". The admin page shows the customer, what to buy, and a link to buy it.
You collect payment and place the supplier order yourself. Online payment is not connected.
Delivery cost is not included in the total.

## Going live
Host it somewhere that runs Node and keeps the `data/` folder (or set `DATA_DIR` to one that is kept), and serve it over HTTPS. `data/` holds customer details.

`npm test` runs the checks. `npm run preview` builds a shop front with no server in `preview/`.
