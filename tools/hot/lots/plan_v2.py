# Plan Hot v2 : (date, cle, categories)  -- s=societe p=politique a=afrique f=finance t=travail b=business i=tech/IA
GARDER={
"papa-a-louer":"s","500000-entreprises-a-reprendre":"bf","peur-de-lia":"sti","vibe-coding-spectacle":"is","freecash-intermediaire":"b",
"ia-perte-de-competences":"ist","gen-z-mode-prive":"si","fausses-start-up-agents":"bi","retour-du-piston":"t","skyfall-ceo-ia":"bit",
"magazine-quartier-n2":"bs","surproduction-intellectuelle":"is","licornes-phoenix":"fb","fausse-odyssee-mockbuster":"sb","patron-a-louer-fractional":"tb",
"jeux-a-somme-nulle":"sb","life-on-film":"sb","tout-le-monde-freelance":"t","ia-societes-delaware":"pib","b2a-vendre-aux-agents":"ib",
"recrutement-tech-2026":"ti","rips-pokemon":"sb","ikea-billie-reconversion":"ti","futur-du-travail-anthropic":"ti","romanciere-ia-coral-hart":"sib",
"grand-bluff-de-lia":"ti","milliards-vers-afrique":"afp",
}
RETIRER=["agent-ia-commission","saas-petits-editeurs","steam-jeux-solo","revenus-ia-brut-ou-commission","ikea-catalogue-prompt","mwm-apps-mobiles",
"ia-rachete-les-avocats","one-person-companies","openworks","micro-influenceurs","podcasts-ia-echec","spines","prix-de-lia","vrai-business-de-lia",
"fin-du-marketing","cfo-ia-first","pub-contre-equity","managers-sans-augmentation"]
AJOUTER=[ # (date, cle section, cats)
("2026-12-02","La GenZ est sexiste","sp"),("2026-11-25","L’insécurité masculine","s"),("2026-11-02","Sauver l’amour","s"),
("2026-11-12","L’amitié est un truc de riches","s"),("2026-11-05","Le boom du survivalisme","s"),("2026-11-05","Quel avenir pour le marché des bébés","sp"),
("2026-12-03","Les Alcooliques anonymes de l’IA","si"),("2026-10-22","En Chine, des chômeurs","st"),("2026-11-10","La GenZ se sent pauvre","sf"),
("2026-12-09","Les ventes de Bibles","s"),("2026-10-20","Les milliardaires créent une nouvelle civilisation","sp"),("2026-10-29","Le boom du minimalisme tech","s"),
("2026-11-16","Les deals secrets de Meta","sp"),("2026-12-18","Les Américains quittent","sp"),("2026-12-28","La recherche du “bien-être”","s"),
("2026-10-14","ChatGPT devient conseiller électoral","pi"),("2026-11-20","Nouvelle stratégie chinoise","p"),("2026-10-29","Le nucléaire occidental","p"),
("2026-10-15","Le business de la manipulation","ps"),
("2026-12-02","Mais pourquoi la bourse","f"),("2026-10-13","Trois scénarios","fp"),("2026-12-16","Les banques se frottent","f"),
("2026-12-17","Votre épargne finance","fi"),("2026-10-28","Le piège à 800Md$","fi"),("2026-10-26","Le grand transfert de richesse","fs"),("2026-10-14","Si l’IA fait le travail","fpt"),
("2026-10-12","Ça se complique pour les jeun","t"),("2026-10-28","Le diplôme ne sert plus","t"),("2026-11-16","Changer de boîte","t"),
("2026-10-16","Le télétravail a eu 3","ts"),("2026-12-04","Tout le monde est au chômage","tb"),("2026-12-14","Grosse dépression chez les dirigeants","ts"),
]
if __name__=="__main__":
    from collections import Counter
    c=Counter(); 
    for v in GARDER.values(): c.update(v)
    for *_,v in AJOUTER: c.update(v)
    print(len(GARDER),len(RETIRER),len(AJOUTER),len(GARDER)+len(AJOUTER)); print(dict(c))
