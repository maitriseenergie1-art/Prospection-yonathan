// Dix variantes sur le renouvellement des équipements d'impression, pour comparer les taux de réponse.
export type Template = { label: string; subject: string; body: string };

const signature = `Bien cordialement,

Le service commercial
SSI Partners
07 68 49 59 45

Si vous ne souhaitez plus recevoir nos messages, répondez simplement « STOP ».`;
const make = (label: string, subject: string, text: string): Template => ({ label, subject, body: `Bonjour,\n\n${text}\n\n${signature}` });

export const TEMPLATES: Template[] = [
  make("Question coût", "Vos équipements d'impression vous coûtent-ils trop cher ?",
`Il est parfois possible de réduire nettement le coût global d'un parc d'impression, tout en passant à des équipements de dernière génération.

Nous avons mis en place avec Canon un dispositif de subvention pour le renouvellement des imprimantes et photocopieurs, sous réserve d'éligibilité.

Avant de parler matériel, nous regardons vos contrats de location, vos frais de maintenance et votre coût à la page, pour identifier les économies possibles. Cette première étude est sans engagement.

Puis-je vous proposer un rapide échange téléphonique ?`),
  make("Très court", "Renouvellement de vos photocopieurs",
`Envisagez-vous de renouveler vos imprimantes ou photocopieurs ?

Un dispositif de subvention mis en place avec Canon permet d'en réduire le coût, sous réserve d'éligibilité.

Auriez-vous dix minutes cette semaine pour vérifier si votre entreprise peut en bénéficier ?`),
  make("Subvention", "Une subvention pour vos équipements d'impression Canon",
`Nous souhaitons attirer votre attention sur un dispositif de financement mis en place en partenariat avec Canon.

Il permet aux entreprises éligibles de bénéficier d'une subvention pour remplacer leurs anciennes imprimantes et photocopieurs par des équipements de dernière génération.

Notre démarche : analyser votre situation, vérifier votre éligibilité, puis vous présenter les solutions les plus intéressantes financièrement.

Seriez-vous disponible pour un bref échange ?`),
  make("Audit des contrats", "Avez-vous revu vos contrats d'impression récemment ?",
`Même lorsque le matériel fonctionne encore, les loyers, la maintenance et le coût des impressions peuvent souvent être optimisés.

Nous vous proposons d'examiner votre installation et vos contrats actuels, sans engagement, afin d'estimer les économies réalisables.

Si un renouvellement est pertinent, un dispositif de subvention avec Canon peut en réduire le coût, sous réserve d'éligibilité.

Quel moment vous conviendrait pour en parler ?`),
  make("Liste des bénéfices", "Moderniser votre parc d'impression avec Canon",
`Voici ce que nous proposons aux professionnels :

- imprimantes multifonctions et photocopieurs Canon de dernière génération, couleur et noir et blanc ;
- numérisation et gestion documentaire ;
- optimisation des consommables et de la maintenance ;
- livraison, installation et mise en service ;
- subvention selon les conditions d'éligibilité.

Souhaitez-vous que nous étudiions votre installation actuelle ?`),
  make("Budget maîtrisé", "Du matériel plus récent, un budget maîtrisé",
`Notre objectif est simple : vous permettre de travailler avec un matériel d'impression plus récent et plus performant, tout en maîtrisant vos dépenses.

Pour cela, nous nous appuyons sur la gamme Canon et sur une enveloppe de subvention destinée au renouvellement, sous réserve d'éligibilité.

Un simple échange suffit pour étudier vos possibilités. Êtes-vous disponible cette semaine ?`),
  make("Productivité", "Vos équipements d'impression vous ralentissent-ils ?",
`Pannes, lenteurs, numérisation compliquée : un matériel vieillissant fait perdre du temps à toute l'équipe.

Les multifonctions Canon de dernière génération améliorent la productivité, et nous accompagnons leur installation et leur mise en service. Un dispositif de subvention peut réduire le coût du renouvellement, sous réserve d'éligibilité.

Rencontrez-vous ce type de difficulté aujourd'hui ?`),
  make("Éligibilité", "Votre entreprise est-elle éligible ?",
`Un dispositif de subvention mis en place avec Canon peut accompagner le renouvellement de vos imprimantes et photocopieurs. Toutes les entreprises n'y sont pas éligibles.

La vérification demande quelques informations sur votre parc et vos contrats actuels, et ne vous engage à rien.

Voulez-vous que nous la fassions ensemble au téléphone ?`),
  make("Coût à la page", "Connaissez-vous votre coût à la page ?",
`Beaucoup d'entreprises connaissent leur loyer de photocopieur, moins leur coût réel à la page une fois la maintenance et les consommables ajoutés.

Nous pouvons le calculer avec vous à partir de vos contrats actuels, puis le comparer à une solution Canon récente, avec subvention selon éligibilité.

Pouvons-nous prévoir un court appel ?`),
  make("Interlocuteur", "Qui gère vos équipements d'impression ?",
`Je cherche la personne qui suit les imprimantes et photocopieurs de votre entreprise.

Nous avons une proposition de renouvellement avec du matériel Canon, accompagnée d'un dispositif de subvention sous réserve d'éligibilité.

Pourriez-vous me mettre en relation avec elle, ou me dire quand la joindre ?`),
];
