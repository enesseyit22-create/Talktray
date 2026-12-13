# Second-chance first-month offer

A discounted first month on the **monthly** plan for people who did not convert. The free trial is unchanged and always wins: anyone the store still offers a trial to sees the trial, not this offer.

| Market | First month | Then |
|---|---|---|
| Turkey | 139.99 TRY | 199.99 TRY |
| United States | 5.49 USD | 7.99 USD |
| Euro countries at 8.99 EUR (AT, BE, CY, DE, EE, ES, FI, FR, GR, HR, IE, IT, LT, LU, LV, MT, NL, PT, SK, SI) | 5.99 EUR | 8.99 EUR |

## Who sees it

`src/services/second-chance.ts` decides. All of these must hold:

- Not Pro, and the store offers no free trial to this account on any plan.
- Store country is one of the markets above (`Purchases.getStorefront()`).
- The store returned the offer for this account (StoreKit discount `first_month_30` / Play option tagged `first-month-30`).
- Either RevenueCat shows a Pro trial that ended without a paid period (`periodType === 'TRIAL'`, inactive),
  or (Android only) the user never subscribed and first saw the paywall at least 3 days ago on this device.
  Apple only lets existing or former subscribers redeem promotional offers, so iOS never uses the second rule.
- Anyone who already paid, or already took this discount, is excluded (that would be a win-back offer).

Buying with the offer never falls back to the full price. If the store refuses the offer, the paywall says so and shows regular prices.

## iOS: new users get an introductory offer

On iOS, accounts that Apple still treats as intro-eligible (new users) get a **paid introductory offer** on `talktray_pro_monthly`: pay as you go, 1 period of 1 month, same prices as above (22 territories). The app shows it as a discounted first month, not a free trial (a free intro is the only thing counted as a trial: `freeTrialDays` ignores non-zero prices), and buys it with the normal `purchasePackage`; RevenueCat/StoreKit applies the intro price. The app re-checks intro eligibility right before buying and refuses rather than charging the full price. Promotional offer `first_month_30` stays for former subscribers.

## Store setup

**App Store** (`talktray_pro_monthly`): promotional offer, reference name "First month 30% off", offer identifier `first_month_30`, pay as you go, 1 period of 1 month, prices only in the territories above.
RevenueCat signs promotional offers, so an **In-App Purchase key** (.p8) must be uploaded in RevenueCat → project → App Store app settings. Without it `getPromotionalOffer` fails and the paywall reports the offer as unavailable.

**Google Play** (`talktray_pro` → base plan `monthly`): offer id `first-month-30`, eligibility **Developer determined**, one discounted phase (single recurring payment for 1 month, fixed price per country), tags `first-month-30` and `rc-ignore-offer`. The `rc-ignore-offer` tag stops RevenueCat from applying the discount automatically to ordinary purchases. Only the markets above get the offer (other countries unavailable).
