import type { Severity } from '../../../models';

/**
 * Correct source/target pairs per target language. The mock engine injects
 * realistic errors into these to produce findings, and uses the original
 * target as the suggested correction. Content is fictional (brand: "Northwind").
 * NBSP = \u00A0 (French typography).
 */

export interface PoolEntry {
  s: string;
  t: string;
}

export interface TermPair {
  en: string;
  approved: string;
  variant: string;
}

export interface AiFindingTemplate {
  checkId: string;
  s: string;
  t: string;
  message: string;
  detail: string;
  expected: string;
  suggestion: string;
  confidence: number;
  sourceFocus?: string;
  targetFocus?: string;
  severity?: Severity;
}

export interface LanguagePool {
  lang: string;
  entries: PoolEntry[];
  termbase: TermPair[];
  untranslated: { en: string; target: string }[];
  placeholderNames: Record<string, string>;
  padding: string[];
  /** Faulty pairs that trip the default custom rules. */
  violations: PoolEntry[];
  ai: AiFindingTemplate[];
  sourceVariants: { a: string; b: string }[];
  /** Locale-specific localized path segment for modified-attribute findings. */
  linkPrefix: string;
}

const NB = '\u00A0';

const FR: LanguagePool = {
  lang: 'fr-FR',
  entries: [
    { s: 'Save 20% today', t: `Économisez 20${NB}% aujourd’hui` },
    { s: 'Add to cart', t: 'Ajouter au panier' },
    { s: '<b>Free shipping</b> on orders over $50', t: `<b>Livraison gratuite</b> dès 50${NB}$ d’achat` },
    { s: 'Your order has shipped and will arrive in 3–5 business days.', t: `Votre commande a été expédiée et arrivera sous 3 à 5${NB}jours ouvrés.` },
    { s: 'Free returns within 30 days.', t: `Retours gratuits sous 30${NB}jours.` },
    { s: 'Are you sure you want to remove this item?', t: `Voulez-vous vraiment supprimer cet article${NB}?` },
    { s: 'Order total: {total}', t: `Total de la commande${NB}: {total}` },
    { s: 'You have {count} items in your cart.', t: `Vous avez {count}${NB}articles dans votre panier.` },
    { s: 'Hi {{firstName}}, your refund of {{amount}} has been processed.', t: 'Bonjour {{firstName}}, votre remboursement de {{amount}} a été traité.' },
    { s: 'Read our <a href="/returns">return policy</a> for details.', t: 'Consultez notre <a href="/returns">politique de retour</a> pour en savoir plus.' },
    { s: 'Click <b>Place order</b> to complete your purchase.', t: 'Cliquez sur <b>Passer la commande</b> pour finaliser votre achat.' },
    { s: 'Track your package<br/>Updated every 2 hours', t: `Suivez votre colis<br/>Mise à jour toutes les 2${NB}heures` },
    { s: 'Save to wishlist', t: 'Ajouter à la liste d’envies' },
    { s: 'Proceed to checkout', t: 'Passer au paiement' },
    { s: 'Enter the 6-digit code sent to %s.', t: `Saisissez le code à 6${NB}chiffres envoyé au %s.` },
    { s: 'Only %d left in stock!', t: `Plus que %d en stock${NB}!` },
    { s: 'Northwind Plus members get free delivery on every order.', t: 'Les membres Northwind Plus bénéficient de la livraison gratuite sur toutes leurs commandes.' },
    { s: 'Price: $1,299.99', t: `Prix${NB}: 1${NB}299,99${NB}$` },
    { s: 'Weight: 2.5 kg', t: `Poids${NB}: 2,5${NB}kg` },
    { s: 'Your password must contain at least 8 characters.', t: `Votre mot de passe doit contenir au moins 8${NB}caractères.` },
    { s: 'Northwind® Gift Cards never expire.', t: 'Les cartes cadeaux Northwind® n’expirent jamais.' },
    { s: 'Download the PDF invoice', t: 'Télécharger la facture PDF' },
    { s: 'Enter your SKU or product ID', t: 'Saisissez votre SKU ou l’identifiant du produit' },
    { s: 'Need help? Contact our support team 24/7.', t: `Besoin d’aide${NB}? Contactez notre équipe d’assistance 24${NB}h/24, 7${NB}j/7.` },
    { s: 'Your seller account has been verified.', t: 'Votre compte vendeur a été vérifié.' },
    { s: 'Request a refund', t: 'Demander un remboursement' },
    { s: 'Estimated delivery: Monday, October 12', t: `Livraison estimée${NB}: lundi 12${NB}octobre` },
    { s: 'Use code WELCOME10 to get 10% off your first order.', t: `Utilisez le code WELCOME10 pour bénéficier de 10${NB}% de réduction sur votre première commande.` },
    { s: 'Sign in to your account', t: 'Connectez-vous à votre compte' },
    { s: 'Payment failed. Please check your card details and try again.', t: 'Échec du paiement. Veuillez vérifier les informations de votre carte et réessayer.' },
    { s: 'This item can’t be shipped to your address.', t: 'Cet article ne peut pas être livré à votre adresse.' },
    { s: 'View all {count} reviews', t: `Voir les {count}${NB}avis` },
    { s: 'Rated 4.8 out of 5 by 2,315 customers', t: `Noté 4,8 sur 5 par 2${NB}315${NB}clients` },
    { s: 'Temperature-sensitive items ship in insulated packaging (max. 8°C).', t: `Les articles sensibles à la température sont expédiés dans un emballage isotherme (8${NB}°C max.).` },
    { s: 'Points expire after 12 months of inactivity.', t: `Les points expirent après 12${NB}mois d’inactivité.` },
    { s: 'Earn 5 points for every $1 spent.', t: `Gagnez 5${NB}points pour chaque 1${NB}$ dépensé.` },
    { s: 'Your subscription renews on {date}.', t: 'Votre abonnement sera renouvelé le {date}.' },
    { s: 'Choose a delivery option:', t: `Choisissez une option de livraison${NB}:` },
    { s: 'Questions about your order? We’re here to help.', t: `Une question sur votre commande${NB}? Nous sommes là pour vous aider.` },
    { s: '<i>Note:</i> Prices include VAT.', t: `<i>Remarque${NB}:</i> Les prix incluent la TVA.` },
    { s: 'Size guide', t: 'Guide des tailles' },
    { s: 'Leave a review', t: 'Laisser un avis' },
    { s: 'Shipping address', t: 'Adresse de livraison' },
    { s: 'Items in your cart are not reserved.', t: 'Les articles de votre panier ne sont pas réservés.' },
    { s: 'We’ve sent a confirmation email to {email}.', t: 'Nous avons envoyé un e-mail de confirmation à {email}.' },
    { s: 'Export your order history as CSV', t: 'Exporter votre historique de commandes au format CSV' },
    { s: 'Your payment was declined. Please try another card.', t: 'Votre paiement a été refusé. Veuillez essayer une autre carte.' },
  ],
  termbase: [
    { en: 'wishlist', approved: 'liste d’envies', variant: 'liste de souhaits' },
    { en: 'checkout', approved: 'paiement', variant: 'caisse' },
    { en: 'seller account', approved: 'compte vendeur', variant: 'compte marchand' },
    { en: 'package', approved: 'colis', variant: 'paquet' },
    { en: 'sign in', approved: 'Connectez-vous', variant: 'Identifiez-vous' },
    { en: 'reviews', approved: 'avis', variant: 'commentaires' },
    { en: 'refund', approved: 'remboursement', variant: 'rétrocession' },
    { en: 'gift cards', approved: 'cartes cadeaux', variant: 'chèques-cadeaux' },
  ],
  untranslated: [
    { en: 'cart', target: 'panier' },
    { en: 'order', target: 'commande' },
    { en: 'checkout', target: 'paiement' },
    { en: 'account', target: 'compte' },
    { en: 'delivery', target: 'livraison' },
    { en: 'shipping', target: 'livraison' },
    { en: 'refund', target: 'remboursement' },
    { en: 'password', target: 'mot de passe' },
    { en: 'reviews', target: 'avis' },
    { en: 'invoice', target: 'facture' },
    { en: 'package', target: 'colis' },
    { en: 'seller', target: 'vendeur' },
    { en: 'payment', target: 'paiement' },
    { en: 'items', target: 'articles' },
    { en: 'customers', target: 'clients' },
  ],
  placeholderNames: { count: 'nombre', total: 'montant', firstName: 'prénom', amount: 'montant', date: 'jour', email: 'courriel' },
  padding: [' pour une expérience d’achat optimale', ' en toute simplicité et sans frais supplémentaires', ' directement depuis votre espace client personnel'],
  violations: [
    { s: 'Northwind Plus members get free delivery on every order.', t: 'Les membres Vent du Nord Plus bénéficient de la livraison gratuite sur toutes leurs commandes.' },
    { s: 'Northwind® Gift Cards never expire.', t: 'Les cartes cadeaux Vent du Nord® n’expirent jamais.' },
    { s: 'Click here to see all offers.', t: 'Cliquez ici pour voir toutes les offres.' },
    { s: 'To change your address, click here.', t: 'Pour modifier votre adresse, cliquez ici.' },
    { s: 'We’ve sent a confirmation email to {email}.', t: 'Nous avons envoyé un email de confirmation à {email}.' },
    { s: 'Check your inbox for the invoice.', t: 'Consultez vos mails pour recevoir la facture.' },
  ],
  ai: [
    {
      checkId: 'ai.mistranslation',
      s: 'Free returns within 30 days.',
      t: `Retours payants sous 30${NB}jours.`,
      message: 'Possible mistranslation',
      detail: '“payants” means “paid”, which contradicts “Free” in the source.',
      expected: 'The translation should say that returns are free of charge.',
      suggestion: `Retours gratuits sous 30${NB}jours.`,
      confidence: 0.94,
      sourceFocus: 'Free',
      targetFocus: 'payants',
    },
    {
      checkId: 'ai.suspicious',
      s: 'This item can’t be shipped to your address.',
      t: 'Cet article peut être livré à votre adresse.',
      message: 'Negation lost',
      detail: 'The source says the item can’t be shipped; the translation says it can be delivered.',
      expected: 'Keep the negation (“ne peut pas”).',
      suggestion: 'Cet article ne peut pas être livré à votre adresse.',
      confidence: 0.97,
      sourceFocus: 'can’t',
      targetFocus: 'peut',
      severity: 'error',
    },
    {
      checkId: 'ai.omissionsAdditions',
      s: 'Your order has shipped and will arrive in 3–5 business days.',
      t: 'Votre commande a été expédiée.',
      message: 'Possible omission',
      detail: 'The delivery estimate (“will arrive in 3–5 business days”) has no equivalent in the translation.',
      expected: 'Translate the complete sentence, including the delivery estimate.',
      suggestion: `Votre commande a été expédiée et arrivera sous 3 à 5${NB}jours ouvrés.`,
      confidence: 0.91,
      sourceFocus: 'will arrive in 3–5 business days',
    },
    {
      checkId: 'ai.omissionsAdditions',
      s: 'Sign in to your account',
      t: 'Connectez-vous gratuitement à votre compte',
      message: 'Possible addition',
      detail: '“gratuitement” (free of charge) does not appear in the source.',
      expected: 'Do not add information that is not in the source.',
      suggestion: 'Connectez-vous à votre compte',
      confidence: 0.82,
      targetFocus: 'gratuitement',
    },
    {
      checkId: 'ai.terminology',
      s: 'Items in your cart are not reserved.',
      t: 'Les articles de votre chariot ne sont pas réservés.',
      message: 'Inconsistent term in context',
      detail: '“chariot” (trolley) is used for “cart”, but the rest of the project uses “panier” (148 occurrences).',
      expected: 'Use “panier” for “cart”, as in the rest of the project.',
      suggestion: 'Les articles de votre panier ne sont pas réservés.',
      confidence: 0.78,
      sourceFocus: 'cart',
      targetFocus: 'chariot',
    },
    {
      checkId: 'ai.mistranslation',
      s: 'Leave a review',
      t: 'Laisser un examen',
      message: 'Possible mistranslation',
      detail: '“examen” means an exam or inspection; in a product-review context “avis” is expected.',
      expected: 'Use the e-commerce sense of “review”.',
      suggestion: 'Laisser un avis',
      confidence: 0.88,
      sourceFocus: 'review',
      targetFocus: 'examen',
    },
    {
      checkId: 'ai.suspicious',
      s: 'Points expire after 12 months of inactivity.',
      t: `Les points expirent après 12${NB}mois d’activité.`,
      message: 'Meaning reversed',
      detail: '“d’activité” (of activity) is the opposite of “of inactivity”.',
      expected: 'The translation should say that points expire after 12 months without activity.',
      suggestion: `Les points expirent après 12${NB}mois d’inactivité.`,
      confidence: 0.93,
      sourceFocus: 'inactivity',
      targetFocus: 'd’activité',
    },
    {
      checkId: 'ai.contextual',
      s: 'Size guide',
      t: 'Guide des dimensions',
      message: 'Context mismatch',
      detail: 'Neighbouring segments refer to clothing sizes (“tailles”); “dimensions” suggests object measurements.',
      expected: 'Use the clothing sense of “size”.',
      suggestion: 'Guide des tailles',
      confidence: 0.71,
      sourceFocus: 'Size',
      targetFocus: 'dimensions',
    },
  ],
  sourceVariants: [
    { a: 'Add to cart', b: 'Add to bag' },
    { a: 'Sign in to your account', b: 'Log in to your account' },
    { a: 'Request a refund', b: 'Ask for a refund' },
  ],
  linkPrefix: '/fr',
};

const DE: LanguagePool = {
  lang: 'de-DE',
  entries: [
    { s: 'Add to cart', t: 'In den Warenkorb' },
    { s: 'Proceed to checkout', t: 'Zur Kasse gehen' },
    { s: 'Free shipping on orders over $50', t: 'Kostenloser Versand ab 50 $ Bestellwert' },
    { s: 'Your order has shipped and will arrive in 3–5 business days.', t: 'Ihre Bestellung wurde versandt und trifft in 3–5 Werktagen ein.' },
    { s: 'You have {count} items in your cart.', t: 'Sie haben {count} Artikel in Ihrem Warenkorb.' },
    { s: 'Order total: {total}', t: 'Gesamtbetrag: {total}' },
    { s: 'Are you sure you want to delete this listing?', t: 'Möchten Sie dieses Angebot wirklich löschen?' },
    { s: 'Price: $1,299.99', t: 'Preis: 1.299,99 $' },
    { s: '<b>Inventory</b> is synced every 15 minutes.', t: '<b>Lagerbestand</b> wird alle 15 Minuten synchronisiert.' },
    { s: 'Read the <a href="/seller-policy">seller policy</a> before publishing.', t: 'Lesen Sie vor der Veröffentlichung die <a href="/seller-policy">Verkäuferrichtlinie</a>.' },
    { s: 'Upload up to %d images per product.', t: 'Laden Sie bis zu %d Bilder pro Produkt hoch.' },
    { s: 'Hi {{sellerName}}, your payout of {{amount}} is on its way.', t: 'Hallo {{sellerName}}, Ihre Auszahlung über {{amount}} ist unterwegs.' },
    { s: 'Your seller account has been verified.', t: 'Ihr Verkäuferkonto wurde verifiziert.' },
    { s: 'Export orders as CSV', t: 'Bestellungen als CSV exportieren' },
    { s: 'Shipping labels can be printed in A4 or 4×6 format.', t: 'Versandetiketten können im Format A4 oder 4×6 gedruckt werden.' },
    { s: 'Return rate: 2.4%', t: 'Rücksendequote: 2,4 %' },
    { s: 'Northwind® Seller Center', t: 'Northwind® Seller Center' },
    { s: 'Payment failed. Please check your bank details.', t: 'Zahlung fehlgeschlagen. Bitte überprüfen Sie Ihre Bankverbindung.' },
    { s: 'Listings with missing GTINs will be hidden.', t: 'Angebote ohne GTIN werden ausgeblendet.' },
    { s: 'Save changes', t: 'Änderungen speichern' },
    { s: 'Last updated: {date}', t: 'Zuletzt aktualisiert: {date}' },
    { s: 'Respond to customer messages within 24 hours.', t: 'Beantworten Sie Kundennachrichten innerhalb von 24 Stunden.' },
    { s: 'Your store is now live!', t: 'Ihr Shop ist jetzt online!' },
    { s: 'Weight must be between 0.1 and 30 kg.', t: 'Das Gewicht muss zwischen 0,1 und 30 kg liegen.' },
    { s: 'Track your package<br/>Updated every 2 hours', t: 'Sendung verfolgen<br/>Alle 2 Stunden aktualisiert' },
    { s: 'Bulk edit prices', t: 'Preise im Stapel bearbeiten' },
    { s: 'Northwind Plus members get free delivery on every order.', t: 'Northwind-Plus-Mitglieder erhalten bei jeder Bestellung kostenlose Lieferung.' },
    { s: 'Need help? Our seller support team answers within 2 hours.', t: 'Brauchen Sie Hilfe? Unser Verkäufer-Support antwortet innerhalb von 2 Stunden.' },
  ],
  termbase: [
    { en: 'cart', approved: 'Warenkorb', variant: 'Einkaufswagen' },
    { en: 'checkout', approved: 'Kasse', variant: 'Checkout' },
    { en: 'listing', approved: 'Angebot', variant: 'Inserat' },
    { en: 'payout', approved: 'Auszahlung', variant: 'Ausschüttung' },
    { en: 'seller account', approved: 'Verkäuferkonto', variant: 'Händlerkonto' },
  ],
  untranslated: [
    { en: 'cart', target: 'Warenkorb' },
    { en: 'orders', target: 'Bestellungen' },
    { en: 'payout', target: 'Auszahlung' },
    { en: 'images', target: 'Bilder' },
    { en: 'prices', target: 'Preise' },
    { en: 'changes', target: 'Änderungen' },
    { en: 'shipping', target: 'Versand' },
    { en: 'listing', target: 'Angebot' },
  ],
  placeholderNames: { count: 'Anzahl', total: 'Summe', sellerName: 'Verkäufername', amount: 'Betrag', date: 'Datum' },
  padding: [' für ein optimales Einkaufserlebnis', ' schnell und unkompliziert in wenigen Schritten', ' jederzeit bequem in Ihrem Verkäuferkonto'],
  violations: [
    { s: 'Northwind® Seller Center', t: 'Nordwind® Verkäuferzentrale' },
    { s: 'Northwind Plus members get free delivery on every order.', t: 'Nordwind-Plus-Mitglieder erhalten bei jeder Bestellung kostenlose Lieferung.' },
  ],
  ai: [
    {
      checkId: 'ai.suspicious',
      s: 'Your store is now live!',
      t: 'Ihr Shop ist jetzt offline!',
      message: 'Meaning reversed',
      detail: '“offline” is the opposite of “live” (online).',
      expected: 'The translation should say the store is now online.',
      suggestion: 'Ihr Shop ist jetzt online!',
      confidence: 0.95,
      sourceFocus: 'live',
      targetFocus: 'offline',
      severity: 'error',
    },
    {
      checkId: 'ai.mistranslation',
      s: 'Bulk edit prices',
      t: 'Preise einzeln bearbeiten',
      message: 'Possible mistranslation',
      detail: '“einzeln” means “individually”, the opposite of editing in bulk.',
      expected: 'Express bulk editing (“im Stapel” / “gesammelt”).',
      suggestion: 'Preise im Stapel bearbeiten',
      confidence: 0.9,
      sourceFocus: 'Bulk',
      targetFocus: 'einzeln',
    },
    {
      checkId: 'ai.omissionsAdditions',
      s: 'Respond to customer messages within 24 hours.',
      t: 'Beantworten Sie Kundennachrichten.',
      message: 'Possible omission',
      detail: 'The time limit (“within 24 hours”) is not translated.',
      expected: 'Include the response time limit.',
      suggestion: 'Beantworten Sie Kundennachrichten innerhalb von 24 Stunden.',
      confidence: 0.89,
      sourceFocus: 'within 24 hours',
    },
  ],
  sourceVariants: [{ a: 'Save changes', b: 'Save edits' }],
  linkPrefix: '/de',
};

const FIL: LanguagePool = {
  lang: 'fil-PH',
  entries: [
    { s: 'Add to cart', t: 'Idagdag sa cart' },
    { s: 'Your order has shipped and will arrive in 3–5 business days.', t: 'Naipadala na ang iyong order at darating ito sa loob ng 3–5 araw ng negosyo.' },
    { s: 'Free returns within 30 days.', t: 'Libreng pagbabalik sa loob ng 30 araw.' },
    { s: 'You have {count} items in your cart.', t: 'Mayroon kang {count} item sa iyong cart.' },
    { s: 'Are you sure you want to cancel this order?', t: 'Sigurado ka bang gusto mong kanselahin ang order na ito?' },
    { s: 'Your refund of {{amount}} has been processed.', t: 'Naproseso na ang iyong refund na {{amount}}.' },
    { s: 'Read our <a href="/help/returns">return policy</a> for details.', t: 'Basahin ang aming <a href="/help/returns">patakaran sa pagbabalik</a> para sa mga detalye.' },
    { s: '<b>Important:</b> Keep your receipt.', t: '<b>Mahalaga:</b> Itago ang iyong resibo.' },
    { s: 'Enter the 6-digit code sent to %s.', t: 'Ilagay ang 6-digit na code na ipinadala sa %s.' },
    { s: 'Contact our support team 24/7.', t: 'Makipag-ugnayan sa aming support team 24/7.' },
    { s: 'Price: $1,299.99', t: 'Presyo: $1,299.99' },
    { s: 'Payment failed. Please try again.', t: 'Hindi nagtagumpay ang pagbabayad. Pakisubukang muli.' },
    { s: 'Request a refund', t: 'Humiling ng refund' },
    { s: 'Track your package<br/>Updated every 2 hours', t: 'Subaybayan ang iyong package<br/>Ina-update kada 2 oras' },
    { s: 'Your account has been verified.', t: 'Na-verify na ang iyong account.' },
    { s: 'Use code WELCOME10 to get 10% off.', t: 'Gamitin ang code na WELCOME10 para makakuha ng 10% diskwento.' },
    { s: 'Sign in to continue', t: 'Mag-sign in para magpatuloy' },
    { s: 'Estimated delivery: {date}', t: 'Tinatayang paghahatid: {date}' },
    { s: 'Items in your cart are not reserved.', t: 'Hindi naka-reserve ang mga item sa iyong cart.' },
    { s: 'Points expire after 12 months.', t: 'Mag-e-expire ang mga puntos pagkalipas ng 12 buwan.' },
    { s: 'Northwind® Gift Cards never expire.', t: 'Hindi kailanman mag-e-expire ang Northwind® Gift Cards.' },
    { s: 'Need help? Chat with us.', t: 'Kailangan ng tulong? Makipag-chat sa amin.' },
    { s: 'Download the PDF invoice', t: 'I-download ang PDF na invoice' },
    { s: 'This item can’t be shipped to your address.', t: 'Hindi maipapadala ang item na ito sa iyong address.' },
    { s: 'Choose a payment method:', t: 'Pumili ng paraan ng pagbabayad:' },
    { s: 'If you do not take action within 7 days, we will add the refund to your Northwind Credit balance.', t: 'Kung hindi ka kikilos sa loob ng 7 araw, idaragdag namin ang refund sa iyong balanse ng Northwind Credit.' },
  ],
  termbase: [
    { en: 'return policy', approved: 'patakaran sa pagbabalik', variant: 'polisiya sa pagsasauli' },
    { en: 'receipt', approved: 'resibo', variant: 'katibayan ng pagbili' },
    { en: 'payment', approved: 'pagbabayad', variant: 'pagbabayaran' },
  ],
  untranslated: [
    { en: 'returns', target: 'pagbabalik' },
    { en: 'payment', target: 'pagbabayad' },
    { en: 'delivery', target: 'paghahatid' },
    { en: 'receipt', target: 'resibo' },
    { en: 'help', target: 'tulong' },
    { en: 'points', target: 'puntos' },
  ],
  placeholderNames: { count: 'bilang', amount: 'halaga', date: 'petsa' },
  padding: [' para sa mas magandang karanasan sa pamimili', ' nang mabilis at walang dagdag na bayad'],
  violations: [
    { s: 'Northwind® Gift Cards never expire.', t: 'Hindi kailanman mag-e-expire ang Hilagang Hangin® Gift Cards.' },
  ],
  ai: [
    {
      checkId: 'ai.mistranslation',
      s: 'Free returns within 30 days.',
      t: 'May bayad ang pagbabalik sa loob ng 30 araw.',
      message: 'Possible mistranslation',
      detail: '“May bayad” means returns have a fee, which contradicts “Free”.',
      expected: 'The translation should say returns are free.',
      suggestion: 'Libreng pagbabalik sa loob ng 30 araw.',
      confidence: 0.93,
      sourceFocus: 'Free',
      targetFocus: 'May bayad',
    },
    {
      checkId: 'ai.suspicious',
      s: 'Your account has been verified.',
      t: 'Hindi pa na-verify ang iyong account.',
      message: 'Meaning reversed',
      detail: '“Hindi pa” (not yet) negates the statement in the source.',
      expected: 'The account has been verified.',
      suggestion: 'Na-verify na ang iyong account.',
      confidence: 0.96,
      targetFocus: 'Hindi pa',
      severity: 'error',
    },
  ],
  sourceVariants: [{ a: 'Request a refund', b: 'Ask for a refund' }],
  linkPrefix: '/ph',
};

const JA: LanguagePool = {
  lang: 'ja-JP',
  entries: [
    { s: 'Add to cart', t: 'カートに追加' },
    { s: 'Proceed to checkout', t: 'レジに進む' },
    { s: 'Your order has shipped and will arrive in 3–5 business days.', t: 'ご注文の商品は発送済みです。3～5営業日以内にお届けします。' },
    { s: 'You have {count} items in your cart.', t: 'カートに{count}点の商品があります。' },
    { s: 'Are you sure you want to delete this item?', t: 'この商品を削除してもよろしいですか？' },
    { s: 'Free shipping on orders over $50', t: '50ドル以上のご注文で送料無料' },
    { s: 'Enter the 6-digit code sent to %s.', t: '%s に送信された6桁のコードを入力してください。' },
    { s: '<b>Note:</b> Prices include tax.', t: '<b>注意：</b>価格は税込みです。' },
    { s: 'Tap <b>Allow</b> to enable notifications.', t: '通知を有効にするには<b>許可</b>をタップしてください。' },
    { s: 'Hi {{name}}, your points expire in {{days}} days.', t: '{{name}}様、ポイントの有効期限まであと{{days}}日です。' },
    { s: 'Settings', t: '設定' },
    { s: 'Sign out', t: 'サインアウト' },
    { s: 'Version {version} is available.', t: 'バージョン{version}が利用可能です。' },
    { s: 'Payment failed. Please try again.', t: 'お支払いに失敗しました。もう一度お試しください。' },
    { s: 'Allow up to 24 hours for changes to take effect.', t: '変更が反映されるまで最大24時間かかる場合があります。' },
    { s: 'Download the PDF receipt', t: 'PDFの領収書をダウンロード' },
    { s: 'Storage: 1.2 GB used of 5 GB', t: 'ストレージ：5GB中1.2GB使用' },
    { s: 'Turn on two-step verification', t: '2段階認証をオンにする' },
    { s: 'Northwind® Rewards', t: 'Northwind® リワード' },
    { s: 'No internet connection.', t: 'インターネットに接続されていません。' },
    { s: 'Retry', t: '再試行' },
    { s: 'Read the <a href="/privacy">privacy policy</a>.', t: '<a href="/privacy">プライバシーポリシー</a>をお読みください。' },
    { s: 'Earn 5% back in points on every order!', t: 'ご注文ごとに5%のポイント還元！' },
  ],
  termbase: [
    { en: 'cart', approved: 'カート', variant: '買い物かご' },
    { en: 'checkout', approved: 'レジ', variant: '精算' },
    { en: 'sign out', approved: 'サインアウト', variant: 'ログアウト' },
  ],
  untranslated: [
    { en: 'cart', target: 'カート' },
    { en: 'settings', target: '設定' },
    { en: 'notifications', target: '通知' },
    { en: 'receipt', target: '領収書' },
    { en: 'points', target: 'ポイント' },
  ],
  placeholderNames: { count: '件数', name: '名前', days: '日数', version: 'バージョン' },
  padding: ['をぜひご利用いただき、快適なショッピングをお楽しみください', '（詳しくはヘルプセンターをご覧ください）'],
  violations: [{ s: 'Northwind® Rewards', t: 'ノースウィンド® リワード' }],
  ai: [
    {
      checkId: 'ai.suspicious',
      s: 'Turn on two-step verification',
      t: '2段階認証をオフにする',
      message: 'Meaning reversed',
      detail: '“オフ” (off) is the opposite of “Turn on”.',
      expected: 'The translation should tell the user to turn the feature on.',
      suggestion: '2段階認証をオンにする',
      confidence: 0.97,
      sourceFocus: 'Turn on',
      targetFocus: 'オフ',
      severity: 'error',
    },
    {
      checkId: 'ai.mistranslation',
      s: 'Allow up to 24 hours for changes to take effect.',
      t: '変更はすぐに反映されます。',
      message: 'Possible mistranslation',
      detail: '“すぐに” (immediately) contradicts “up to 24 hours”.',
      expected: 'Mention that changes can take up to 24 hours.',
      suggestion: '変更が反映されるまで最大24時間かかる場合があります。',
      confidence: 0.92,
      sourceFocus: 'up to 24 hours',
      targetFocus: 'すぐに',
    },
  ],
  sourceVariants: [{ a: 'Sign out', b: 'Log out' }],
  linkPrefix: '/ja',
};

export const POOLS: Record<string, LanguagePool> = {
  'fr-FR': FR,
  'de-DE': DE,
  'fil-PH': FIL,
  'ja-JP': JA,
};

export function poolFor(lang: string): LanguagePool {
  return POOLS[lang] ?? FR;
}
