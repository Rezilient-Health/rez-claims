# Direct-charge sandbox

Finance uses a dedicated synthetic merchant. No claim, payment reserve, remittance or patient data enters the exercise.

```mermaid
flowchart TD
 A[Finance confirms test seller] --> B[Create merchant and customer on Stripe]
 B --> C[Seller completes Stripe hosted onboarding]
 C --> D{Card capability active?}
 D -->|No| C
 D -->|Yes| E[Finance reviews the test amount and application fee]
 D --> F[Check bank visibility and payout capability separately]
 E --> G{Confirm direct charge?}
 G -->|Cancel| H[Keep test order unchanged]
 G -->|Yes| I[Merchant receives payment intent]
 I --> J[Verify signed payment and dispute events]
 J --> K{Refund approved?}
 K -->|Yes| L[Refund the test buyer once]
 K -->|No| M[Review decline or dispute in Stripe]
 F --> N[Verify signed payout events independently]
 N --> O[Finance reviews any failed payout]
```
