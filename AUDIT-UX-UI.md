# Audit UX/UI de Campus

27 décembre 2026 · Chrome stable 159 sur macOS · Données fictives de Campus.

Les chiffres de la première passe décrivent la version qui a servi de point de départ à la [deuxième passe sur les parcours](#deuxième-passe-sur-les-parcours). Celle-ci reprend les 25 familles de parcours, avec 14 constats supplémentaires, de U31 à U44, et ses propres mesures. Les deux séries de tests se recoupent.

## Lecture du produit

Campus suit le travail d’une personne qui prépare un cours, le partage avec une classe, puis évalue les étudiants. Une classe et une année donnent son sens à une note. Pour un étudiant, le lien transmis doit suffire pour trouver le support, la prochaine échéance ou l’entrée du quiz. Il doit pouvoir identifier ce qui a été reçu, ce qui reste à faire et ce qui restera privé.

La page de travail privilégie les libellés, les grilles denses et les raccourcis. Le lecteur garde un rythme de lecture plus calme. Les surfaces papier, la typographie, les objets illustrés, les quatre accents et les icônes de navigation permettent de passer d’une vue à l’autre sans changer de vocabulaire. L’audit conserve ces choix, la navigation et les règles de publication décrites dans PRODUCT.md, DESIGN.md, GLOSSARY.md et les contrats d’ingénierie.

Le premier repère d’un nouvel enseignant est la prochaine séance. Pour un usage quotidien, la priorité est de reprendre une sélection, une recherche, une saisie ou une correction au bon endroit. Après une interruption, le dernier état confirmé doit être identifiable. Avec le clavier ou un texte agrandi, les destinations, les consignes et les actions de secours doivent rester atteignables.

## Protocole et garde-fous

- Cartographie par l’arbre syntaxique Svelte, puis rapprochement avec les pages réellement montées. Les 30 pages, 4 frontières d’erreur, 2 gabarits et le document de secours ont des responsabilités distinctes. Les liens directs, paramètres, onglets et fenêtres sont rattachés à la page qui les héberge.
- Navigation Playwright dans Chrome isolé, avec identité WebAuthn virtuelle, base locale jetable, scénarios privés et publics, sans utiliser les sessions personnelles. Les confirmations sensibles, les fournisseurs, les inscriptions et les courriels restent dans les scénarios fictifs. Aucun appel de publication, d’envoi ou de clôture réelle.
- Relevé initial avant changement, puis reprise dans les mêmes conditions. Vues principales à 320, 375, 390, 639, 640, 641, 767, 768, 769, 810, 1023, 1024, 1025, 1280, 1440 et 1920 px. Fenêtres et variantes courtes à 320, 390 et 1440 px. Captures en clair à 1440 et en sombre à 320, mouvement réduit. Essais complémentaires à hauteur réduite et avec la taille de texte racine doublée. Le zoom de page à 200 % réduit la largeur CSS disponible, le doublement de la police teste une autre contrainte.
- Mesures axe-core 4.14.1 pour les règles WCAG A et AA disponibles jusqu’à 2.2 et les bonnes pratiques. Injection dans le navigateur de mesure uniquement. Les tests applicatifs ordinaires conservent leur politique de sécurité. Examen complémentaire des titres, groupes, noms, contenus longs, contrastes, cibles, clavier, focus, filtres et retours. Une alerte nécessite un diagnostic et un contrôle automatisé sans alerte ne vaut pas une certification.
- Priorité aux corrections partagées. Une nouvelle page, une nouvelle règle métier, un nouveau droit, un changement de sauvegarde ou de validation restent hors périmètre. Chaque lot est réversible séparément par ses seules modifications de présentation ou de test. Les travaux locaux antérieurs restent en place.

## Couverture mesurée

<!-- prettier-ignore -->
| Série | Vues et variantes | Largeurs cumulées | Débordements > 1 px | Survols | Tabulations relevées | Scans axe | Sans alerte | Nom | Région | Cible |
|---|---|---|---|---|---|---|---|---|---|---|
| Initiale | 87 | 872 | 0 | 1697 | 1408 | 174 | 101 | 73 | 1 | 1 |
| Reprise | 87 | 872 | 0 | 1695 | 1410 | 174 | 101 | 73 | 1 | 1 |

Les relevés comptent les occurrences, y compris les contrôles communs. Les dernières colonnes comptent les scans où la règle est signalée. Le contrôle par tabulation s’arrête au premier retour au début ou à la sortie du document. La taille de texte doublée fait l’objet d’une mesure distincte.

### Résultats et dénominateurs

Le registre compte **30 écarts** dont deux blocages en faible hauteur, quatorze problèmes majeurs, onze problèmes modérés et trois finitions. Les priorités concernent les conditions effectivement reproduites. La création de quiz, la distribution manuelle de codes, le retour aux résultats de recherche et la reprise d’une saisie ont fait l’objet de vérifications spécifiques.

| Unité                                       |                     Inventaire | Exploration et mesure                                                       |        Correction ciblée | Vérification                                                              |
| ------------------------------------------- | -----------------------------: | --------------------------------------------------------------------------- | -----------------------: | ------------------------------------------------------------------------- |
| Routes de page                              |                             30 | 30 ouvertes et exercées                                                     |                       24 | 30 revues, dont 24 avec un constat ciblé                                  |
| Erreurs applicatives et document de secours |                          4 + 1 | 4 vues mesurées et 1 repli forcé                                            |                        0 | 5 scénarios d’affichage couverts dans les tests d’erreur                  |
| Sous-vues                                   |                            104 | 104 reliées à une interaction, dont 96 avec une trace dans leur bloc source |                       34 | 34 reprises ciblées et 70 examinées dans les parcours                     |
| Composants Svelte                           |                            255 | 232 observés dans les relevés, 255 inventoriés dans le code                 |                       29 | 231 observés après intervention, dont les 29 modifiés                     |
| Déclarations de contrôle                    | 710 au départ, 711 après ajout | 618 associées à des emplacements observés                                   | 21 existantes et 1 ajout | 613 associées à des emplacements revus, dont 22 sur 22 directement visées |
| Emplacements de contrôle distincts          |                   695 puis 696 | 604 observés, 518 associés à un geste                                       |                       22 | 599 repérés en reprise                                                    |
| Familles de parcours                        |                             25 | 25 exercées                                                                 |                       21 | 25 couvertes au cumul des séries, dont 21 avec contrôle ciblé             |
| Scénarios du projet                         |                   252 à la fin | 252 exécutés, dont 35 dans le projet mobile                                 |     2 nouveaux scénarios | 252 réussis à leur dernière exécution                                     |

Les 87 états mesurés correspondent à 30 pages, quatre erreurs et 53 variantes supplémentaires. Plusieurs variantes partagent la même URL. Les deux gabarits de navigation et les 50 points de serveur sont répertoriés à part. Les 104 sous-vues produit comprennent 38 détails dépliables, 19 confirmations, 11 fenêtres, 19 panneaux, sept groupes d’onglets, quatre menus, quatre infobulles, un groupe de sélection et une fenêtre contextuelle. Les primitives internes sont incluses dans les 133 composants d’interface génériques, aux côtés des 122 composants produit. L’inventaire d’icônes relève 72 chemins d’import Lucide distincts.

Un emplacement désigne une paire fichier et ligne. Plusieurs déclarations peuvent partager une ligne et un déclencheur peut déléguer le rendu à un bouton. Les relevés associent 449 emplacements au survol, 505 au focus et 326 à un clic, une saisie, un changement, un basculement ou un contact tactile. Ces ensembles se recouvrent. Les 22 déclarations directement visées incluent les gestionnaires, noms et styles propres aux contrôles. Les effets indirects des conteneurs et des primitives sont décomptés séparément. Le symbole † signale les contrôles directement modifiés dans l’annexe.

**Exploration partielle pour la couverture geste par geste.** Les 92 emplacements sans rapprochement automatique et les 23 composants sans trace de rendu sont marqués dans l’annexe. Certains correspondent à des interactions validées par un test de parcours, notamment les variantes de secours et les contrôles conditionnels. On ne peut pas déduire une activation de chaque contrôle à partir du nombre de tests réussis.

## Registre par écran

E désigne une session enseignante, I une invitation, O une demande applicative, S une salle privée, P un lien publié, L un accès libre, Q une salle publique avec code pour participer et D une entrée enseignante par lien direct. Les tests d’accès incluent aussi les liens invalides et les sessions expirées. Les actions décrivent les possibilités de la vue. La colonne des relevés identifie les variantes ouvertes dans Chrome. Les séries chiffrées indiquent survols et arrêts au clavier cumulés, puis le nombre de scénarios réussis sur le total exécuté pour les familles associées. Ces dernières peuvent couvrir plusieurs écrans. Les codes relient chaque constat à sa preuve, à la recommandation et au résultat plus bas.

<!-- prettier-ignore -->
| Accès et chemin | But, éléments, actions et sous-vues | États et points à préserver | Relevés, interactions et scénarios | Constats et suivi |
|---|---|---|---|---|
| **Accueil et navigation** · E<br>`/` | Reprendre la prochaine séance, parcourir le mois, rejoindre cours, classes et échéances. Rail, tiroir, menu personnel, apparence et recherche. | Aucune séance, sélection du jour, mois chargé ou en erreur, barre réduite. L’accès direct à la séance conserve son contexte. | `home` · `theme` · `search` · `user` · `searchEmpty`<br>91 survols, 76 tabulations. Tests 20/20 · `home-responsive`, `sidebar-navigation-stability`, `navigation-coherence`, `visual-harmonization`, `course-workspace-search`, `notifications`<br>Reprise de 5/5 états. | U02, U12, U19, U20, U21, U28<br>Corrigé et vérifié |
| **Activer l’espace** · I<br>`/activation` | Vérifier l’identité, créer la clé, rejoindre l’accueil. Étapes, aide et accès existant. | Invitation absente, expirée, vérifiée, clé indisponible ou en cours. L’identité reste non modifiable. | `activate`<br>6 survols, 5 tabulations. Tests 12/12 · `auth`, `action-feedback`<br>Reprise de 1/1 état. | Aucun écart propre à cet écran.<br>Audité |
| **Autoriser une application** · O<br>`/autoriser` | Lire l’application et les droits, déplier chaque groupe, sélectionner, accepter ou refuser. | Demande invalide, minimale ou complète, personne concernée, envoi et échec. Choix explicite des droits étendus. | `consent`<br>2 survols, 2 tabulations. Tests 10/10 · `mcp-consent-groups`, `native-application-actions`, `remote-access`, `action-feedback`<br>Reprise de 1/1 état. | U07<br>Corrigé et vérifié |
| **Répertoire de classe** · P<br>`/classes/[classId]` | Filtrer les cartes de cours par nom, restaurer la liste, ouvrir le cours, accéder aux notifications et aux pages légales. | Classe, année, compteur, extraits limités à deux lignes. Une recherche vide et un lien indisponible ont des issues différentes. | `directory` · `noCourses`<br>20 survols, 17 tabulations. Tests 10/10 · `public-directory-identity`, `studio-reading`, `quiz-email`<br>Reprise de 2/2 états. | U14, U23<br>Corrigé et vérifié |
| **Conditions d’utilisation** · L<br>`/conditions-utilisation` | Consulter les règles, passer par le sommaire, suivre un renvoi, revenir par le pied de page. | Sommaire latéral ou dépliable, sections ancrées. Les paragraphes restent de largeur limitée. | `terms`<br>17 survols, 19 tabulations. Tests 3/3 · `legal`, `metadata`<br>Reprise de 1/1 état. | Aucun écart propre à cet écran.<br>Audité |
| **Politique de confidentialité** · L<br>`/confidentialite` | Retrouver finalités, destinataires, durées, droits et cookies depuis les formulaires. | Accès direct à la section cookies, tableau et sommaire. Renvois depuis l’authentification et les quiz. | `privacy`<br>25 survols, 26 tabulations. Tests 3/3 · `legal`, `metadata`<br>Reprise de 1/1 état. | U08<br>Corrigé et vérifié |
| **Connexion** · L<br>`/connexion` | Se connecter avec une clé, suivre le lien vie privée et déplier l’aide de récupération. | Clé disponible ou absente, attente, refus, session renouvelée ou expirée. L’aide s’ouvre sans navigation. | `login` · `loginHelp`<br>10 survols, 5 tabulations. Tests 13/13 · `auth`, `action-feedback`, `session-verification`<br>Reprise de 2/2 états. | Aucun écart propre à cet écran.<br>Audité |
| **Connexion depuis une application** · O<br>`/connexion/application` | Identifier le client, s’authentifier, poursuivre vers le consentement, reprendre une demande périmée. | Demande invalide, session à renouveler ou valide. Retour explicite vers l’application d’origine. | `oauth`<br>2 survols, 2 tabulations. Tests 9/9 · `remote-access`, `native-application-actions`, `auth`<br>Reprise de 1/1 état. | U07<br>Corrigé et vérifié |
| **Applications connectées** · E<br>`/enseignant/applications` | Copier les commandes, consulter les droits et l’activité, révoquer, examiner le calendrier, choisir les associations et synchroniser. | Liste vide ou autorisée, copie refusée, modifications non enregistrées, lien invalide, conflit, déconnexion. Les droits restent près de l’activité. | `apps`<br>23 survols, 22 tabulations. Tests 10/10 · `agent-connection`, `application-activity`, `account-navigation`, `calendar-subscription`, `daily-calendar-sync`, `precision-calendar`, `native-application-actions`<br>Reprise de 1/1 état. | U04<br>Corrigé et vérifié |
| **Classes** · E<br>`/enseignant/classes` | Choisir, créer ou modifier une classe, rattacher un cours, rechercher, importer, ajouter ou corriger des noms, associer une adresse, confirmer un retrait. | Liste vide ou filtrée, doublons, homonymes, validation, attente, reprise. La classe et ses cours restent ensemble. | `classes` · `newClass` · `classEdit` · `newStudent` · `changeStudent` · `classImport` · `classDelete` · `attach`<br>93 survols, 71 tabulations. Tests 17/17 · `class-association`, `class-year-default`, `action-feedback`, `quiz-email`, `teaching-form-feedback`, `student-selection`<br>Reprise de 8/8 états. | U01, U03, U04, U21, U22, U23, U26<br>Corrigé et vérifié |
| **Fin d’année et historique** · E<br>`/enseignant/classes/annees` | Sélectionner l’année, relire les effectifs et PDF, archiver, poursuivre ou suspendre chaque cours, confirmer la clôture et reprendre le nettoyage. | Année vide, ouverte, archivée, clôturée, nettoyage en attente. L’étape de confirmation reformule les conséquences. | `years` · `archive` · `closeout`<br>74 survols, 54 tabulations. Tests 7/7 · `annual-summary`<br>Reprise de 3/3 états. | U29<br>Corrigé et vérifié |
| **Informations et accès** · E<br>`/enseignant/compte` | Vérifier le compte, modifier le nom, enregistrer ou annuler, naviguer vers les applications. | Profil inchangé, saisie, erreur, réponse tardive, sortie non enregistrée. Le rôle et l’adresse restent en lecture seule. | `account`<br>19 survols, 17 tabulations. Tests 6/6 · `account`, `account-navigation`, `native-application-actions`<br>Reprise de 1/1 état. | Aucun écart propre à cet écran.<br>Audité |
| **Mes cours** · E<br>`/enseignant/modules` | Rechercher, filtrer par classe et état, réinitialiser, créer un cours, rejoindre l’atelier ou les raccourcis Préparer, Barème et Partage. | Premier cours, sans classe, à relire, mis de côté, aucun résultat. La sélection est conservée au retour. | `catalogue`<br>35 survols, 34 tabulations. Tests 3/3 · `course-class-filter`, `studio-teaching`, `navigation-roundtrip`<br>Reprise de 1/1 état. | U03, U04<br>Corrigé et vérifié |
| **Préparer un cours** · E<br>`/enseignant/modules/[moduleId]` | Modifier les informations, agrandir la description, renseigner références privées, supports, consignes, dossiers, documents, exercices, présentation, classe et séances. | Onglets manuels ou sélecteur. Brouillon, attente, hors ligne, conflit, réconciliation, avertissement de sortie. L’enregistrement distingue la saisie de la version confirmée. | `edit` · `prepare` · `resources` · `planning` · `privateLinks` · `newLesson`<br>192 survols, 142 tabulations. Tests 32/32 · `module-section-navigation`, `module-page-navigation`, `course-autosave`, `drafts`, `optional-fields`, `preparation-publication-refinements`, `precision-module`<br>Reprise de 6/6 états. | U04, U17, U27<br>Corrigé et vérifié |
| **Vue d’ensemble du cours** · E<br>`/enseignant/modules/[moduleId]/atelier` | Changer de rubrique, chercher dans les contenus, ouvrir une ressource, modifier la bonne section, retrouver la classe, le calendrier, les évaluations et l’accès étudiant. | Cours lié, sans contenus, page partagée ou privée, résultats et retour. Chaque raccourci garde son contexte. | `atelier`<br>36 survols, 36 tabulations. Tests 13/13 · `course-workspace-search`, `module-section-navigation`, `module-page-navigation`<br>Reprise de 1/1 état. | U04, U11<br>Corrigé et vérifié |
| **Barème** · E<br>`/enseignant/modules/[moduleId]/bareme` | Parcourir la grille, ajouter ou éditer une section, retirer une ligne, ajuster les résultats, simuler, consulter les dates, enregistrer ou annuler. | Lecture continue, sélection compacte, validation, formulaire incomplet, points à revoir, simulation privée. Les maxima et les contributions restent associés aux critères. | `rubric` · `rubricEdit` · `rubricDates` · `simulate`<br>186 survols, 136 tabulations. Tests 15/15 · `rubric-points`, `rubric-validation-recovery`, `rubric-planning-polish`, `grading-desk`, `disclosure-layout`<br>Reprise de 4/4 états. | U19, U27<br>Corrigé et vérifié |
| **Partage du cours** · E<br>`/enseignant/modules/[moduleId]/publication` | Vérifier la préparation, parcourir l’aperçu, comparer, actualiser les références, ouvrir, copier, activer la diffusion ou dépublier. | Incomplet, première activation, divergence, actif, conflit, retrait et archives. Le rendu de lecture est commun au public. | `publication` · `checklist` · `compare`<br>47 survols, 41 tabulations. Tests 25/25 · `publication`, `precision-publication`, `publication-association`, `preparation-publication-refinements`<br>Reprise de 3/3 états. | U02, U18, U19, U26<br>Corrigé et vérifié |
| **Quiz du cours** · E<br>`/enseignant/modules/[moduleId]/quiz` | Créer, lire ou dupliquer, modifier paramètres, questions et notation, archiver, vérifier le lancement et ouvrir la salle. | Sans question, brouillon enregistré, à vérifier, conflit ou sujet figé. Les détails s’ouvrent sans perdre la liste. | `quiz` · `quizEdit` · `quizParams` · `quizQuestion` · `quizLaunch` · `quizRemove` · `quizLink`<br>133 survols, 111 tabulations. Tests 16/16 · `quiz-teacher`, `quiz-library`, `grading-integration`<br>Reprise de 7/7 états. | U01, U02, U04, U13, U21, U25, U26, U28, U30<br>Corrigé et vérifié |
| **Nouveau cours** · E<br>`/enseignant/modules/nouveau` | Saisir le titre, ouvrir les renseignements facultatifs, passer à l’éditeur complet, créer ou annuler. | Court, complet, validation, limite de longueur, création en attente et réception. Le titre suffit pour démarrer. | `create` · `newFull`<br>40 survols, 37 tabulations. Tests 6/6 · `module-short-creation`, `class-association`, `teaching-workflows`<br>Reprise de 2/2 états. | U27<br>Corrigé et vérifié |
| **Notation** · E<br>`/enseignant/notation` | Choisir classe et module, actualiser, consulter politique, calcul et blocages, exporter, finaliser ou rouvrir, filtrer et choisir un étudiant ou une évaluation. | Registre vide, sélection, filtres, blocages, PDF prêt ou refusé. L’export de classe précède les filtres et reste global. | `grades` · `assessments` · `blockers` · `export` · `policy` · `finalize`<br>137 survols, 131 tabulations. Tests 13/13 · `grading-desk`, `grading-responsive`, `grading-selection`, `grading-interactions`, `grading-context-memory`, `pdf`<br>Reprise de 6/6 états. | U03, U18, U26<br>Corrigé et vérifié |
| **Correction individuelle** · E<br>`/enseignant/notation/[contextId]/[studentId]` | Parcourir l’index, changer d’évaluation, saisir les points, contrôler remise, absence et bilan, enregistrer ou copier le commentaire privé. | Critère vide, zéro, maximum, brouillon, incident, conflit, correction figée. L’historique reste consultable indépendamment de la saisie. | `correction` · `indexEmpty`<br>66 survols, 60 tabulations. Tests 7/7 · `correction-workspace`, `correction-responsive`, `correction-reliability`, `grading`, `precision-calendar`<br>Reprise de 2/2 états. | U04, U11<br>Corrigé et vérifié |
| **Mode soutenance** · E<br>`/enseignant/notation/[contextId]/soutenance/[assessmentId]` | Sélectionner une ou plusieurs personnes, prévoir ou décaler les créneaux, chronométrer, évaluer, commenter, changer ou enregistrer un passage. | Sélection libre, planning, individuel et groupe, pause, report, conflit, bilan. Le chronomètre ne valide rien. | `oral` · `passage` · `oralChoose` · `schedule` · `oralEmpty`<br>71 survols, 52 tabulations. Tests 5/5 · `oral-defense`<br>Reprise de 5/5 états. | U11, U18<br>Corrigé et vérifié |
| **Propositions de correction** · D<br>`/enseignant/propositions` | Rechercher les propositions, filtrer points ou commentaires, comparer enregistré, proposé et retenu, accepter, refuser ou revenir à la grille. | Liste, proposition périmée, décisions séparées, brouillon et conflit. La comparaison expose les valeurs avant toute décision. | `proposals` · `proposalList`<br>65 survols, 60 tabulations. Tests 5/5 · `proposal-comparison`<br>Reprise de 2/2 états. | U03, U04, U06, U11<br>Corrigé et vérifié |
| **Bibliothèque de quiz** · E<br>`/enseignant/quiz` | Rechercher, changer l’année ou l’état, consulter, dupliquer, choisir le cours de destination, ouvrir une salle ou ses résultats. | Bibliothèque vide, filtres, archive en lecture seule, chargement, erreur et reprise. Les actions de chaque quiz restent groupées. | `library` · `newQuiz` · `emptyQuery`<br>48 survols, 27 tabulations. Tests 15/15 · `quiz-library`, `quiz-teacher`<br>Reprise de 3/3 états. | U01, U02, U04, U05, U10, U15, U16, U21, U24, U26, U29<br>Corrigé et vérifié |
| **Salle enseignant** · S<br>`/enseignant/quiz/[runId]` | Remettre des codes, relire le groupe, inviter par courriel simulé, démarrer ou abandonner, rechercher, consulter les incidents et les détails, clôturer et préparer une autre session. | Accueil, participants, temps, déconnexion, fermeture, rattrapage et nouveaux inscrits. La distribution manuelle reste disponible. | `room`<br>45 survols, 45 tabulations. Tests 16/16 · `quiz-teacher`, `quiz-runtime`, `quiz-email`<br>Reprise de 1/1 état. | U02, U11, U18, U26<br>Corrigé et vérifié |
| **Liens étudiants** · E<br>`/enseignant/vue-etudiante` | Ouvrir ou copier le répertoire de chaque classe ou un cours publié. Revenir aux cours. | Aucun lien, un ou plusieurs cours, copie réussie ou manuelle. Séparation claire entre les destinations publiques et la navigation privée. | `publicLinks`<br>17 survols, 17 tabulations. Tests 7/7 · `student-navigation`, `course-workspace-search`<br>Reprise de 1/1 état. | U04, U17<br>Corrigé et vérifié |
| **Mentions légales** · L<br>`/mentions-legales` | Lire les informations de l’éditeur et de l’hébergeur, accéder au contact et aux autres textes. | Sommaire replié ou déployé, contact direct. Définitions et coordonnées sont regroupées. | `legal`<br>17 survols, 18 tabulations. Tests 3/3 · `legal`, `metadata`<br>Reprise de 1/1 état. | Aucun écart propre à cet écran.<br>Audité |
| **Lecteur de cours** · P<br>`/modules/[contextId]` | Revenir à la classe, copier le lien, chercher, parcourir supports, quiz, dossiers et ressources. Filtrer, paginer, ouvrir un atelier, un corrigé, un document, le barème vierge ou les modalités de remise. | Aperçu commun, liens profonds, contenu vide ou long, code copiable, navigation au clavier, feuille sur mobile. Les échéances renvoient à la bonne remise. | `course` · `courseSearch` · `dossiers` · `dossierOpen` · `links` · `quizzes` · `viewCourse` · `signup`<br>131 survols, 97 tabulations. Tests 35/35 · `course-reader`, `public-course-presentation`, `studio-reading`, `quiz-course-polling`, `student-navigation`, `course-workspace-search`<br>Reprise de 8/8 états. | U01, U02, U14, U19, U21<br>Corrigé et vérifié |
| **Participation au quiz** · Q<br>`/modules/[contextId]/quiz/[runId]` | Lire les consignes, rejoindre avec le code, attendre l’admission, répondre, naviguer, revoir, remettre, puis consulter une fois la correction. | Plein écran indisponible, reprise, saisie en attente, enregistrement confirmé, fin du temps, correction expirée. Aucun annuaire à l’entrée. | `join`<br>11 survols, 11 tabulations. Tests 25/25 · `quiz-student`, `quiz-join-retry`, `quiz-runtime`<br>Reprise de 1/1 état. | Aucun écart propre à cet écran.<br>Audité |
| **Notifications par e-mail** · P<br>`/notifications/[action]` | Ouvrir depuis le pied de page, saisir une adresse et cocher l’accord, confirmer, conserver le lien ou retirer son accord. | Inscription désactivée, formulaire, reçu, lien incomplet, désinscription. La soumission reste explicite. | `subscribe` · `withdraw` · `signup`<br>4 survols, 3 tabulations. Tests 6/6 · `quiz-email`<br>Reprise de 3/3 états. | U09<br>Corrigé et vérifié |
| **Erreur générale** · L<br>`/ (+error)` | Comprendre l’échec, vérifier l’adresse, revenir vers une destination sûre. | Page inconnue ou erreur interne, aide neutre et liens publics. | `unknown`<br>7 survols, 7 tabulations. Tests 1/1 · `errors`<br>Reprise de 1/1 état. | Aucun écart propre à cet écran.<br>Audité |
| **Erreur de classe** · L<br>`/classes (+error)` | Comprendre l’indisponibilité et retrouver le lien transmis. | Classe absente ou non partagée. Aucune liste privée proposée. | `badclass`<br>8 survols, 7 tabulations. Tests 2/2 · `errors`, `public-directory-identity`<br>Reprise de 1/1 état. | Aucun écart propre à cet écran.<br>Audité |
| **Erreur enseignant** · E<br>`/enseignant (+error)` | Récupérer après une ressource privée introuvable ou une erreur du chargement. | La navigation de travail reste disponible dans la limite de la session. | `badteacher`<br>14 survols, 14 tabulations. Tests 1/1 · `errors`<br>Reprise de 1/1 état. | Aucun écart propre à cet écran.<br>Audité |
| **Erreur de cours** · L<br>`/modules (+error)` | Retrouver la classe quand le contexte est connu, sinon redemander le lien. | Indisponibilité, erreur serveur ou cliente. Aucune reprise sur un brouillon privé. | `badcourse`<br>7 survols, 7 tabulations. Tests 1/1 · `errors`<br>Reprise de 1/1 état. | Aucun écart propre à cet écran.<br>Audité |
| **Secours HTML** · L<br>`src/error.html` | Lire le message lorsque le rendu complet échoue et revenir à une page sûre. | Document autonome. Aucun détail technique attendu. | Défaillance forcée sans JavaScript, contrôle du document de secours.<br>Tests 1/1 · `errors` | Aucun écart propre à cet écran.<br>Audité |

### Mesures par état

Les chiffres séparés par une flèche donnent le relevé initial puis la reprise. N désigne un nom à examiner, R une région et C une cible. Pour le comptage axe, chaque paire correspond au nombre de passages signalés sur les deux mesures par état. Les passages et positions de contrôle se répètent entre vues. Les captures de la série ont été reprises par lots. Les découvertes plus tardives ont été contrôlées séparément.

<!-- prettier-ignore -->
| Écran | État observé | Largeurs | Survols | Arrêts clavier | Scans signalés | Motifs à la reprise |
|---|---|---:|---:|---:|---:|---|
| Accueil et navigation | `home` | 16 → 16 | 25 → 25 | 24 → 24 | 1 → 1 | N |
| Accueil et navigation | `theme` | 3 → 3 | 25 → 25 | 24 → 24 | 1 → 1 | N, R |
| Accueil et navigation | `search` | 3 → 3 | 13 → 13 | 12 → 12 | 1 → 1 | N |
| Accueil et navigation | `user` | 3 → 3 | 25 → 25 | 14 → 14 | 1 → 1 | N |
| Accueil et navigation | `searchEmpty` | 3 → 3 | 3 → 3 | 2 → 2 | 1 → 1 | N |
| Activer l’espace | `activate` | 16 → 16 | 6 → 6 | 5 → 5 | 0 → 0 | — |
| Autoriser une application | `consent` | 16 → 16 | 2 → 2 | 2 → 2 | 0 → 0 | — |
| Répertoire de classe | `directory` | 16 → 16 | 10 → 10 | 10 → 10 | 2 → 2 | N |
| Répertoire de classe | `noCourses` | 3 → 3 | 10 → 10 | 7 → 7 | 0 → 0 | — |
| Conditions d’utilisation | `terms` | 16 → 16 | 17 → 17 | 19 → 19 | 0 → 0 | — |
| Politique de confidentialité | `privacy` | 16 → 16 | 25 → 25 | 26 → 26 | 0 → 0 | — |
| Connexion | `login` | 16 → 16 | 5 → 5 | 5 → 5 | 0 → 0 | — |
| Connexion | `loginHelp` | 3 → 3 | 5 → 5 | 0 → 0 | 0 → 0 | — |
| Connexion depuis une application | `oauth` | 16 → 16 | 2 → 2 | 2 → 2 | 0 → 0 | — |
| Applications connectées | `apps` | 16 → 16 | 23 → 23 | 22 → 22 | 1 → 1 | N |
| Classes | `classes` | 16 → 16 | 64 → 64 | 49 → 49 | 1 → 1 | N |
| Classes | `newClass` | 3 → 3 | 4 → 4 | 3 → 3 | 1 → 1 | N |
| Classes | `classEdit` | 3 → 3 | 3 → 3 | 2 → 2 | 1 → 1 | N |
| Classes | `newStudent` | 3 → 3 | 5 → 5 | 4 → 4 | 1 → 1 | N |
| Classes | `changeStudent` | 3 → 3 | 4 → 4 | 3 → 3 | 1 → 1 | N |
| Classes | `classImport` | 3 → 3 | 6 → 6 | 5 → 5 | 1 → 1 | N |
| Classes | `classDelete` | 3 → 3 | 3 → 3 | 2 → 2 | 1 → 1 | N |
| Classes | `attach` | 3 → 3 | 4 → 4 | 3 → 3 | 1 → 1 | N |
| Fin d’année et historique | `years` | 16 → 16 | 18 → 18 | 18 → 18 | 1 → 1 | N |
| Fin d’année et historique | `archive` | 3 → 3 | 28 → 28 | 27 → 27 | 1 → 1 | N |
| Fin d’année et historique | `closeout` | 3 → 3 | 28 → 28 | 9 → 9 | 1 → 1 | N |
| Informations et accès | `account` | 16 → 16 | 19 → 19 | 17 → 17 | 1 → 1 | N |
| Mes cours | `catalogue` | 16 → 16 | 35 → 35 | 34 → 34 | 1 → 1 | N |
| Préparer un cours | `edit` | 16 → 16 | 29 → 29 | 26 → 26 | 1 → 1 | N |
| Préparer un cours | `prepare` | 16 → 16 | 26 → 26 | 23 → 23 | 1 → 1 | N |
| Préparer un cours | `resources` | 16 → 16 | 47 → 47 | 39 → 39 | 1 → 1 | N |
| Préparer un cours | `planning` | 16 → 16 | 27 → 27 | 24 → 24 | 1 → 1 | N |
| Préparer un cours | `privateLinks` | 3 → 3 | 31 → 31 | 28 → 28 | 1 → 1 | N |
| Préparer un cours | `newLesson` | 3 → 3 | 32 → 32 | 2 → 2 | 1 → 1 | N |
| Vue d’ensemble du cours | `atelier` | 16 → 16 | 36 → 36 | 36 → 36 | 1 → 1 | N |
| Barème | `rubric` | 16 → 16 | 35 → 35 | 31 → 31 | 1 → 1 | N |
| Barème | `rubricEdit` | 16 → 16 | 104 → 104 | 100 → 100 | 1 → 1 | N, C |
| Barème | `rubricDates` | 3 → 3 | 42 → 42 | 1 → 1 | 1 → 1 | N |
| Barème | `simulate` | 3 → 3 | 5 → 5 | 4 → 4 | 1 → 1 | N |
| Partage du cours | `publication` | 16 → 16 | 36 → 36 | 32 → 32 | 1 → 1 | N |
| Partage du cours | `checklist` | 3 → 3 | 8 → 8 | 7 → 7 | 1 → 1 | N |
| Partage du cours | `compare` | 3 → 3 | 3 → 3 | 2 → 2 | 1 → 1 | N |
| Quiz du cours | `quiz` | 16 → 16 | 25 → 25 | 24 → 24 | 1 → 1 | N |
| Quiz du cours | `quizEdit` | 16 → 16 | 22 → 22 | 22 → 22 | 1 → 1 | N |
| Quiz du cours | `quizParams` | 3 → 3 | 10 → 10 | 9 → 9 | 1 → 1 | N |
| Quiz du cours | `quizQuestion` | 3 → 3 | 22 → 22 | 6 → 6 | 1 → 1 | N |
| Quiz du cours | `quizLaunch` | 3 → 3 | 3 → 3 | 2 → 2 | 1 → 1 | N |
| Quiz du cours | `quizRemove` | 3 → 3 | 27 → 26 | 25 → 25 | 1 → 1 | N |
| Quiz du cours | `quizLink` | 3 → 3 | 24 → 24 | 23 → 23 | 1 → 1 | N |
| Nouveau cours | `create` | 16 → 16 | 17 → 17 | 17 → 17 | 1 → 1 | N |
| Nouveau cours | `newFull` | 3 → 3 | 23 → 23 | 20 → 20 | 1 → 1 | N |
| Notation | `grades` | 16 → 16 | 46 → 46 | 44 → 44 | 1 → 1 | N |
| Notation | `assessments` | 16 → 16 | 42 → 42 | 42 → 42 | 1 → 1 | N |
| Notation | `blockers` | 16 → 16 | 37 → 36 | 36 → 36 | 1 → 1 | N |
| Notation | `export` | 3 → 3 | 3 → 3 | 2 → 2 | 1 → 1 | N |
| Notation | `policy` | 3 → 3 | 7 → 7 | 6 → 6 | 1 → 1 | N |
| Notation | `finalize` | 3 → 3 | 2 → 2 | 1 → 1 | 1 → 1 | N |
| Correction individuelle | `correction` | 16 → 16 | 39 → 39 | 36 → 36 | 1 → 1 | N |
| Correction individuelle | `indexEmpty` | 3 → 3 | 27 → 27 | 24 → 24 | 1 → 1 | N |
| Mode soutenance | `oral` | 16 → 16 | 20 → 20 | 19 → 19 | 1 → 1 | N |
| Mode soutenance | `passage` | 16 → 16 | 23 → 23 | 23 → 23 | 1 → 1 | N |
| Mode soutenance | `oralChoose` | 3 → 3 | 8 → 8 | 7 → 7 | 1 → 1 | N |
| Mode soutenance | `schedule` | 3 → 3 | 3 → 3 | 2 → 2 | 1 → 1 | N |
| Mode soutenance | `oralEmpty` | 3 → 3 | 17 → 17 | 1 → 1 | 1 → 1 | N |
| Propositions de correction | `proposals` | 16 → 16 | 42 → 42 | 39 → 39 | 1 → 1 | N |
| Propositions de correction | `proposalList` | 16 → 16 | 23 → 23 | 21 → 21 | 1 → 1 | N |
| Bibliothèque de quiz | `library` | 16 → 16 | 24 → 23 | 20 → 20 | 1 → 1 | N |
| Bibliothèque de quiz | `newQuiz` | 3 → 3 | 5 → 5 | 4 → 4 | 1 → 1 | N |
| Bibliothèque de quiz | `emptyQuery` | 3 → 3 | 19 → 20 | 3 → 4 | 1 → 1 | N |
| Salle enseignant | `room` | 16 → 16 | 45 → 45 | 45 → 45 | 1 → 1 | N |
| Liens étudiants | `publicLinks` | 16 → 16 | 17 → 17 | 17 → 17 | 1 → 1 | N |
| Mentions légales | `legal` | 16 → 16 | 17 → 17 | 18 → 18 | 0 → 0 | — |
| Lecteur de cours | `course` | 16 → 16 | 20 → 20 | 15 → 15 | 1 → 1 | N |
| Lecteur de cours | `courseSearch` | 3 → 3 | 3 → 3 | 2 → 2 | 1 → 1 | N |
| Lecteur de cours | `dossiers` | 16 → 16 | 23 → 23 | 17 → 17 | 1 → 1 | N |
| Lecteur de cours | `dossierOpen` | 3 → 3 | 23 → 23 | 17 → 17 | 1 → 1 | N |
| Lecteur de cours | `links` | 16 → 16 | 20 → 20 | 15 → 15 | 1 → 1 | N |
| Lecteur de cours | `quizzes` | 16 → 16 | 19 → 20 | 14 → 15 | 1 → 1 | N |
| Lecteur de cours | `viewCourse` | 3 → 3 | 21 → 21 | 16 → 16 | 1 → 1 | N |
| Lecteur de cours | `signup` | 3 → 3 | 2 → 2 | 1 → 1 | 1 → 1 | N |
| Participation au quiz | `join` | 16 → 16 | 11 → 11 | 11 → 11 | 0 → 0 | — |
| Notifications par e-mail | `subscribe` | 16 → 16 | 1 → 1 | 1 → 1 | 0 → 0 | — |
| Notifications par e-mail | `withdraw` | 16 → 16 | 1 → 1 | 1 → 1 | 0 → 0 | — |
| Erreur générale | `unknown` | 16 → 16 | 7 → 7 | 7 → 7 | 0 → 0 | — |
| Erreur de classe | `badclass` | 16 → 16 | 8 → 7 | 7 → 7 | 0 → 0 | — |
| Erreur enseignant | `badteacher` | 16 → 16 | 14 → 14 | 14 → 14 | 1 → 1 | N |
| Erreur de cours | `badcourse` | 16 → 16 | 7 → 7 | 7 → 7 | 0 → 0 | — |

## Parcours et contrôles croisés

<!-- prettier-ignore -->
| Tâche | Manipulation et résultat attendu | Familles de tests | Réussis / exécutés | Changements ciblés |
|---|---|---|---|---|
| Activer puis se reconnecter | Invitation, clé virtuelle, refus, aide, session expirée et retour autorisé. | auth action-feedback session-verification | 13/13 | — |
| Gérer les accès | Consentement, groupes de droits, refus, activité et révocation fictive. | mcp-consent-groups native-application-actions agent-connection remote-access application-activity | 6/6 | U04 U07 |
| Retrouver sa séance | Mois, jour, recherche, raccourcis, rail et tiroir, préférence au retour. | home-responsive sidebar-navigation-stability navigation-coherence visual-harmonization course-workspace-search | 19/19 | U04 U12 U19 U20 U28 |
| Mettre à jour son profil | Modifier, abandonner, garder un changement plus récent après une réponse tardive. | account account-navigation clean-save-states | 5/5 | — |
| Associer son calendrier | Abonnement, choix des associations, synchronisation simulée et conflit. | calendar-subscription daily-calendar-sync precision-calendar | 4/4 | — |
| Préparer une classe | Créer, choisir l’année, importer, corriger une fiche, rattacher un cours. | class-association class-year-default teaching-form-feedback student-selection | 5/5 | U01 U03 U22 U23 |
| Créer et retrouver un cours | Titre seul, saisie complète, choix d’une classe, filtres, retour. | module-short-creation course-class-filter studio-teaching current-year-module-context | 7/7 | U03 U04 U27 |
| Préparer et reprendre | Sections, dates, pièces, états de saisie, déconnexion et réconciliation entre deux onglets. | module-page-navigation module-section-navigation course-autosave drafts optional-fields precision-module module-historical-cancel | 22/22 | U04 U11 U17 U27 |
| Construire le barème | Sections, validation, dates, maxima et simulation sans altérer les notes. | rubric-points rubric-validation-recovery rubric-planning-polish disclosure-layout | 11/11 | U19 U27 |
| Partager puis actualiser | Blocage initial, comparaison des versions, mise à jour et retrait dans la fixture. | preparation-publication-refinements publication publication-association precision-publication deadline-prerequisite | 26/26 | U02 U18 U19 |
| Ouvrir la vue étudiante | Lien direct, copie, nouvel onglet et séparation entre brouillon et publication. | student-navigation public-directory-identity navigation-roundtrip | 4/4 | U14 U17 U23 |
| Lire et retrouver une remise | Répertoire, contenus, documents, recherche, onglets et ancre d’échéance. | course-reader public-course-presentation studio-reading course-workspace-search | 31/31 | U02 U14 U19 |
| Gérer son inscription | Information et accord, retrait, formulaire expiré et envoi simulé. | quiz-email | 6/6 | U01 U02 U09 |
| Préparer un quiz | Copie, lecture seule, question, durée, notation et conflit. | quiz-library quiz-teacher | 15/15 | U01 U02 U05 U10 U13 U15 U16 U21 U24 U25 U26 U28 U29 U30 |
| Piloter une salle | Ouverture, codes, inscriptions, incidents, refus, passage suivant et clôture fictive. | quiz-teacher quiz-runtime quiz-course-polling | 12/12 | U02 U11 U18 U26 U28 |
| Répondre au quiz | Code, reprise, navigation, perte réseau, soumission, résultat et correction. | quiz-student quiz-join-retry quiz-runtime | 25/25 | — |
| Parcourir la notation | Changer de groupe, étudiant ou évaluation, filtrer, ouvrir et revenir à la grille. | grading-desk grading-responsive grading-selection grading-interactions grading-context-memory grading-navigation-performance table-row-navigation | 13/13 | U03 U18 U26 |
| Corriger et enregistrer | Note vide, zéro, remise, commentaire, réponse perdue et conflit. | correction-workspace correction-responsive correction-reliability grading grading-integration | 7/7 | U04 U11 |
| Tenir une soutenance | Groupe, planning, minuterie, report, saisie, étudiant suivant. | oral-defense | 5/5 | U11 U18 |
| Relire une proposition | File filtrée, comparaison et décisions distinctes par valeur. | proposal-comparison | 5/5 | U03 U04 U06 U11 |
| Finaliser et exporter | Blocages, PDF individuel et complet malgré les filtres. | pdf studio-assessment grading-desk correction-reliability | 9/9 | U18 |
| Passer à l’année suivante | Année vide ou non, archivage, choix de conservation, clôture fictive et reprise. | annual-summary | 7/7 | U29 |
| Consulter les informations légales | Sommaire, ancres, renvois et métadonnées publiques. | legal metadata | 3/3 | U08 |
| Récupérer après une erreur | Erreur de rendu, lien invalide, repli neutre et retour sûr. | errors notifications teacher-reliability | 4/4 | U27 |
| Traverser les formats | Liens, boutons, survol, clavier, apparence, protection de la saisie et mobile. | mobile-integration design form-security framing interface-polish ux-second-lot teaching-workflows | 8/8 | U04 U18 U19 U21 U26 |

## Sous-vues et actions conditionnelles

Les numéros désignent les 104 déclarations de sous-vue dans les pages et composants produit. Un même composant peut également apparaître dans plusieurs contextes. Les onglets de navigation entre pages, les états d’un formulaire et les déclencheurs internes des primitives partagées sont suivis dans les autres registres. Le repère indique la famille de tests associée, complétée par les manipulations décrites et les essais ciblés. Il ne garantit pas qu’une assertion sur chaque détail existe dans cette famille. Les numéros U désignent les changements revus spécifiquement dans ces sous-vues.

<!-- prettier-ignore -->
| N° et écran | Interface | Action et résultat contrôlé | Repère | État |
|---|---|---|---|---|
| 001 · Bibliothèque de quiz | Onglets · État de la liste, Tous, Actifs et Archivés | Actifs, retour du navigateur, effacement à 320 px | `library` · `quiz-library` | U05 U10 U15 · Corrigé et vérifié |
| 002 · Bibliothèque de quiz | Fenêtre · Consultation du quiz d’une année fermée | Lecture seule, rotation et retour, titre long | `quiz-library` | U01 U02 U21 · Corrigé et vérifié |
| 003 · Bibliothèque de quiz | Fenêtre · Création et duplication, choix du cours | Cours, destination et saisie, annulation et copie | `newQuiz` · `quiz-library` | U01 U02 U21 · Corrigé et vérifié |
| 004 · Fin d’année et historique | Décision · Bilan et confirmation de clôture | Clôture puis purge de l’année fictive | `closeout` · `annual-summary` | Audité |
| 005 · Fin d’année et historique | Détail · Détail enregistré pour un étudiant | Premier puis dernier étudiant dans un groupe de 12 | `annual-summary` | Audité |
| 006 · Fin d’année et historique | Panneau · Historique du suivi par cours | Cours et suivi de l’année archivée | `annual-summary` | Audité |
| 007 · Applications connectées | Détail · Commandes de reconnexion et modification des droits | Afficher, masquer et recopier la commande | `apps` · `agent-connection` | Audité |
| 008 · Autoriser une application | Détail · Portées et droits par groupe | Déplier les portées et accepter ou refuser | `mcp-consent-groups` | Audité |
| 009 · Applications connectées | Détail · Révocation d’une application | Réponse invalide, puis confirmation vérifiée | `native-application-actions` | Audité |
| 010 · Connexion | Détail · Aide après la perte d’une clé | Entrée, fermeture et aide disponible sans clé | `loginHelp` · `auth` | Audité |
| 011 · Applications connectées | Détail · Liste des séances à vérifier | Associations ambiguës du calendrier, consultation et retour | `calendar-subscription` | Audité |
| 012 · Notation | Panneau · Règles de l’année | Simulation et statut du calcul | `policy` · `grading-desk` | Audité |
| 013 · Correction individuelle | Onglets · Groupes de critères | Critères et saisie de la correction | `grading-desk` | Audité |
| 014 · Correction individuelle | Détail · Référentiel de calcul | Lecture d’une note finalisée | `grading` | Audité |
| 015 · Correction individuelle | Détail · Détail des sections du référentiel | Ouverture des trois sections figées | `grading` | Audité |
| 016 · Correction individuelle | Détail · Commentaire semestriel privé | Lecture du commentaire figé | `correction-reliability` | Audité |
| 017 · Correction individuelle | Décision · Confirmation de sortie de la correction | Sortie et reprise de la correction | `correction-reliability` | U26 · Corrigé et vérifié |
| 018 · Notation | Panneau · Décision de finalisation | État de préparation et décision de finalisation | `finalize` · `grading-desk` | Audité |
| 019 · Notation | Détail · État de préparation du PDF | Sans JavaScript, résumé du PDF et liste à compléter | `pdf` | Audité |
| 020 · Notation | Panneau · Options d’export | Résumé et essai de génération locale | `export` · `pdf` | U18 · Corrigé et vérifié |
| 021 · Notation | Panneau · Filtres de notation du téléphone | Filtrer, appliquer et réinitialiser à 320 px | `filters` · `grading-responsive` | U03 U18 · Corrigé et vérifié |
| 022 · Mode soutenance | Panneau · Choix d’un autre passage | Rechercher, choisir et retourner à la notation | `oralChoose` · `oral-defense` | U11 U18 · Corrigé et vérifié |
| 023 · Mode soutenance | Décision · Confirmer ou annuler la sortie du passage | Brouillon de passage et changement de sélection | `oral-defense` | Audité |
| 024 · Mode soutenance | Panneau · Gestion du planning | Planning, passage reporté et retour | `schedule` · `oral-defense` | U18 · Corrigé et vérifié |
| 025 · Mode soutenance | Décision · Confirmation des modifications du planning | Vérification et validation du planning | `oral-defense` | Audité |
| 026 · Mode soutenance | Détail · Créneau, durée et composition d’un groupe | Groupe et horaire du passage | `oral-defense` | Audité |
| 027 · Mode soutenance | Détail · Informations et saisie par critère | Ouverture au clavier dans le passage | `passage` · `oral-defense` | Audité |
| 028 · Mode soutenance | Détail · Durée indicative du minuteur | Dépliage au clavier et minuteur manuel | `passage` · `oral-defense` | Audité |
| 029 · Propositions de correction | Choix · Filtres de la file de propositions | Recherche, absence de résultat et effacement | `proposalList` · `studio-assessment` | U03 · Corrigé et vérifié |
| 030 · Propositions de correction | Onglets · Groupes de la comparaison | Comparer propositions et points saisis | `proposal-comparison` | U06 · Corrigé et vérifié |
| 031 · Propositions de correction | Détail · Détails du calcul et critères retirés | Valeur incomplète et détail du diagnostic | `proposal-comparison` | Audité |
| 032 · Propositions de correction | Décision · Confirmation de sortie de la proposition | Quitter avec brouillon puis continuer | `proposal-comparison` | Audité |
| 033 · Barème | Détail · Aperçu de la description d’une évaluation | Markdown non enregistré et mise à jour | `rubric-points` | Audité |
| 034 · Barème | Menu · Actions de ligne, ordre et retrait | Monter, navigation et Échap | `rubricMenu` · `rubric-points` | U19 · Corrigé et vérifié |
| 035 · Barème | Détail · Calcul des résultats | Ouvrir et refermer le calcul au clavier | `simulate` · `grading-desk` | Audité |
| 036 · Barème | Détail · Configuration des résultats existants | Nommer une section et vérifier la persistance | `rubric-points` | Audité |
| 037 · Barème | Détail · Dates et consignes de remise | Afficher les dates et revenir aux sections | `rubricDates` · `rubric-planning-polish` | Audité |
| 038 · Barème | Décision · Confirmation de sortie ou remplacement | Conflit, continuer puis recharger | `rubric-points` | Audité |
| 039 · Barème | Décision · Confirmation du retrait d’une section | Abandonner la suppression ou retirer du brouillon | `rubric-points` | Audité |
| 040 · Barème | Détail · Sélection des évaluations d’un résultat | Consulter les sections prises en compte | `rubric-points` | Audité |
| 041 · Barème | Détail · Précautions si le barème est utilisé | Déplier la précaution dans le barème utilisé | `rubric-points` | Audité |
| 042 · Barème | Panneau · Simulation de résultat | Varier le maximum et lire le total | `simulate` · `grading-desk` | Audité |
| 043 · Barème | Détail · Détail d’une évaluation simulée | Ouvrir les trois simulations de section | `grading-desk` | Audité |
| 044 · Barème | Détail · Synthèse des résultats indépendants | Afficher la configuration et reprendre le calcul | `rubric-points` | Audité |
| 045 · Politique de confidentialité | Détail · Sommaire compact des trois pages légales | Trois sommaires étroits ouverts au clavier | `legal` · `legal` | U08 · Corrigé et vérifié |
| 046 · Lecteur de cours | Onglets · Vues de code et fichiers | Changer de langage ou fichier, copier | `public-course-presentation` | Audité |
| 047 · Lecteur de cours | Détail · Critères du dossier | Accès direct et ouverture du détail | `course-reader` | Audité |
| 048 · Lecteur de cours | Détail · Sections du document de référence | Sections et titres longs, retour au texte | `public-course-presentation` | Audité |
| 049 · Lecteur de cours | Détail · Critères détaillés d’une évaluation | Déplier la consigne et les critères | `dossierOpen` · `public-course-presentation` | Audité |
| 050 · Lecteur de cours | Détail · Règles de notation et de retard | Cible de notation explicite et rechargement | `course-reader` | Audité |
| 051 · Lecteur de cours | Détail · Mise en page PDF | Ancre PDF, ouverture et focus | `course-reader` | Audité |
| 052 · Lecteur de cours | Onglets · Onglets d’exercice et de corrigé | Consigne et correction facultative | `public-course-presentation` | Audité |
| 053 · Lecteur de cours | Panneau · Sommaire du support et retour à la lecture | Choisir un titre, lecture puis retour | `public-course-presentation` | Audité |
| 054 · Lecteur de cours | Décision · Avertissement avant correction | Vérifier puis ouvrir le corrigé | `public-course-presentation` | Audité |
| 055 · Lecteur de cours | Détail · Choix intermédiaire de rubrique | Sans JavaScript, parcourir les rubriques | `student-navigation` | Audité |
| 056 · Lecteur de cours | Panneau · Sélecteur de rubrique sur téléphone | Changer de rubrique à 320 px | `sections` · `student-navigation` | U14 · Corrigé et vérifié |
| 057 · Lecteur de cours | Onglets · Supports, dossiers, quiz et ressources | Parcourir les quatre rubriques du cours | `dossiers` · `student-navigation` | Audité |
| 058 · Partage du cours | Panneau · Préparation du partage | Préparation, contrôles et aperçu | `checklist` · `publication` | Audité |
| 059 · Partage du cours | Détail · Détail des actions de préparation | Sans JavaScript, ouvrir la liste de préparation | `publication` | Audité |
| 060 · Partage du cours | Menu · Liens du cours et de la classe | Menu du cours, choix du lien et Échap | `courseLinks` · `course-workspace-search` | U19 · Corrigé et vérifié |
| 061 · Partage du cours | Panneau · Comparaison avant mise à jour | Défilement et aperçu, comparaison des versions | `compare` · `publication` | U18 · Corrigé et vérifié |
| 062 · Partage du cours | Détail · Sections de l’aperçu en colonne | Sans JavaScript, sommaire de l’aperçu | `publication` | Audité |
| 063 · Partage du cours | Panneau · Sections de l’aperçu mobile | Changer de section au format mobile | `publication` | Audité |
| 064 · Partage du cours | Décision · Confirmation du retrait | Conséquences, annulation ou retrait fictif | `unpublish` · `publication` | Audité |
| 065 · Salle enseignant | Fenêtre · Codes individuels, recherche du lien et copie | Atteindre les douze copies et fermer | `attendance` · `quiz-library` | U18 · Corrigé et vérifié |
| 066 · Quiz du cours | Panneau · Paramètres et durée | Titre, durée et incréments | `quizParams` · `quiz-teacher` | U02 · Corrigé et vérifié |
| 067 · Quiz du cours | Panneau · Édition d’une question et de ses réponses | Trois types, maximum, ajout de choix et clavier | `quiz-library` | U25 U26 · Corrigé et vérifié |
| 068 · Quiz du cours | Décision · Reprise ou abandon du brouillon | Brouillon conservé ou rechargé | `quiz-teacher` | Audité |
| 069 · Quiz du cours | Fenêtre · Comparaison des versions | Choisir une des versions en conflit | `quiz-library` | Audité |
| 070 · Quiz du cours | Détail · Version de départ d’un conflit | Déplier la version de départ du quiz | `quiz-library` | Audité |
| 071 · Quiz du cours | Aide · Infobulle de modification ou consultation | Survol de Modifier, accès à l’éditeur | `quiz-teacher` | U28 · Corrigé et vérifié |
| 072 · Quiz du cours | Aide · Infobulle de résultats | Survol, focus et Échap après clôture | `quiz-teacher` | U28 · Corrigé et vérifié |
| 073 · Quiz du cours | Décision · Confirmation du lancement | Vérification et ouverture d’une salle fictive | `quizLaunch` · `quiz-teacher` | Audité |
| 074 · Salle enseignant | Fenêtre · Invitation facultative par courriel | Liste des destinataires, erreurs, fournisseur simulé | `invitation` · `quiz-email` | U18 · Corrigé et vérifié |
| 075 · Notifications par e-mail | Fenêtre · Demande de code et consentement | Saisie et consentement fictif, retour sans envoi | `signup` · `quiz-email` | U01 U02 · Corrigé et vérifié |
| 076 · Quiz du cours | Fenêtre · Association à une ligne de notation | Choix de la ligne lors de la préparation | `quiz-library` | Audité |
| 077 · Quiz du cours | Aide · Infobulle d’accès à la salle | Survol puis fermeture avant le détail de salle | `quiz-teacher` | U28 · Corrigé et vérifié |
| 078 · Participation au quiz | Panneau · Liste des questions et état des réponses | Réponses, progression et reprise | `quiz-student` | Audité |
| 079 · Participation au quiz | Décision · Confirmation de remise définitive | Remise bloquée avant confirmation des réponses | `quiz-student` | Audité |
| 080 · Salle enseignant | Calendrier · Aide sur les données et le suivi | Accès au lien de confidentialité et retour | `quiz-teacher` | Audité |
| 081 · Salle enseignant | Détail · Données de participation | Sans JavaScript, ouverture du suivi | `quiz-teacher` | Audité |
| 082 · Salle enseignant | Panneau · Détail d’une personne | Consulter, annuler une décision, revenir à la ligne | `roomStudent` · `quiz-teacher` | U02 · Corrigé et vérifié |
| 083 · Salle enseignant | Décision · Confirmation d’une décision de salle | Vérifier la conséquence, annuler ou confirmer | `abandon` · `quiz-teacher` | Audité |
| 084 · Salle enseignant | Panneau · Composition d’une nouvelle salle | Liste des candidats et sélection | `quiz-teacher` | Audité |
| 085 · Accueil et navigation | Fenêtre · Recherche globale ou dans le lecteur | Ctrl + K, une lettre, flèches, attente, panne et reprise | `search` · `course-workspace-search` | U02 U12 · Corrigé et vérifié |
| 086 · Informations et accès | Décision · Sortie sans enregistrer et historique | Historique avec brouillon et retour | `account-navigation` | Audité |
| 087 · Accueil et navigation | Aide · Aperçu d’une journée au survol ou au focus | Focus sur un jour et changement de mois | `home-responsive` | U28 · Corrigé et vérifié |
| 088 · Accueil et navigation | Détail · Calendrier mensuel compact | Mois précédent, année suivante et retour | `home` · `home-responsive` | Audité |
| 089 · Accueil et navigation | Menu · Menu personnel | Compte, libellé complet et restitution du focus | `user` · `sidebar-navigation-stability` | U19 U20 · Corrigé et vérifié |
| 090 · Accueil et navigation | Menu · Thème et couleur d’accent | Deux modes, quatre accents et raccourcis | `theme` · `visual-harmonization` | U19 · Corrigé et vérifié |
| 091 · Classes | Fenêtre · Création et modification de la classe | Création et modification avec ou sans saisie | `newClass` · `action-feedback` | U22 · Corrigé et vérifié |
| 092 · Classes | Décision · Abandon de la fiche classe | Poursuivre ou abandonner, focus aux deux largeurs | `action-feedback` | U22 · Corrigé et vérifié |
| 093 · Classes | Fenêtre · Rattachement d’un cours | Cours, année et disponibilité | `attach` · `class-association` | U22 · Corrigé et vérifié |
| 094 · Classes | Décision · Abandon de la modification du lien | Continuer ou abandonner, vérification du focus | `class-association` | U22 · Corrigé et vérifié |
| 095 · Classes | Décision · Remplacement après conflit de saisie | État de conflit et rétablissement | `teaching-form-feedback` | Audité |
| 096 · Classes | Fenêtre · Création, édition et import de personnes | Nom, import, erreur et sélection | `newStudent` · `action-feedback` | U01 U21 · Corrigé et vérifié |
| 097 · Classes | Décision · Confirmation de retrait d’une personne | Retour et retrait fictif après confirmation | `classDelete` · `action-feedback` | Audité |
| 098 · Préparer un cours | Détail · Version de départ du cours à comparer | Comparer le texte avec la version de départ | `course-autosave` | Audité |
| 099 · Nouveau cours | Détail · Informations facultatives | Ouvrir et conserver les options à la création | `create` · `module-short-creation` | Audité |
| 100 · Préparer un cours | Onglets · Rubriques de l’éditeur | Aller aux séances, ressources et préparation | `prepare` · `module-section-navigation` | Audité |
| 101 · Préparer un cours | Décision · Confirmation de sortie ou de remplacement du brouillon | Coupure réseau, reprise, réessai contrôlé | `student-navigation` | U27 · Corrigé et vérifié |
| 102 · Préparer un cours | Panneau · Navigation du cours sur téléphone | Changer de section sans perdre les champs | `module` · `module-page-navigation` | Audité |
| 103 · Préparer un cours | Détail · Dossier et références privées | Déplier les références privées du cours | `privateLinks` · `preparation-publication-refinements` | Audité |
| 104 · Classes | Détail · Consentements aux invitations | Consentement et association d’adresse fictive | `classes` · `quiz-email` | Audité |

## Registre des écarts

Les écarts sont classés par impact. P0 bloque une tâche essentielle, P1 gêne fortement son exécution, P2 ralentit ou rend le résultat incertain et P3 concerne la finition. Les premières mesures précèdent les changements d’interface. U18 à U30 ont été reproduits au cours des contre-vérifications, avant leur lot de correction.

<!-- prettier-ignore -->
| Code et priorité | Emplacement et reproduction | Observation, cause et impact | Recommandation et bénéfice attendu | Vérification et état |
|---|---|---|---|---|
| **U01** · P0 | Bibliothèque de quiz, Quiz du cours, Lecteur de cours, Classes<br>À 320 × 400 px, doubler la taille du texte et ouvrir Créer un quiz puis Dupliquer. | Dans dialog-content la grille centrée ne borne pas sa hauteur. Création s’étend de −254 à 654 px, duplication de −394 à 794 px, sans défilement interne. Impossible de lire la consigne et d’atteindre les deux extrémités au toucher. | Limiter la hauteur à la zone visible et laisser défiler le contenu. Conserver les fenêtres qui gèrent déjà un défilement dédié. | Bords dans la fenêtre, sélection et boutons atteignables avec Tab et par défilement.<br>**Corrigé et vérifié** |
| **U18** · P0 | Salle enseignant, Notation, Mode soutenance, Partage du cours<br>Ouvrir Codes individuels ou Inviter par e-mail à 320 × 400 px avec texte doublé. Refaire dans les filtres de notation et les comparaisons de publication. | Pendant la reprise, la zone intérieure mesure 0 px pour 8 955 px de codes et 0 px pour 160 px d’information sur les invitations. Les en-têtes et pieds non réductibles prennent toute la hauteur. D’autres panneaux ne laissent que 32 à 64 px de lecture. | Sur surface étroite ou basse, faire défiler le panneau entier au lieu de comprimer sa liste. Garder la lecture fixe sur grand écran et la remise des codes sans courriel. | Aucun corps de panneau réduit à zéro. Tous les boutons de copie atteignables après défilement, fermeture au clavier et titre accessible.<br>**Corrigé et vérifié** |
| **U02** · P1 | Bibliothèque de quiz, Quiz du cours, Salle enseignant, Lecteur de cours, Accueil et navigation, Partage du cours<br>Ouvrir Créer un quiz à 320 px ou Paramètres du quiz à 320 × 400. Agrandir ensuite le texte dans la demande de code et la recherche. | La croix en position absolue passe sur « Choisissez le cours dans lequel… » et sur la description des paramètres. Les rectangles de texte et de fermeture se croisent. Au doublement, le titre peut aussi passer sous la croix, dont la largeur double. | Réserver la place de l’action uniquement quand elle est présente et borner sa taille. Autoriser les retours du titre. Conserver la grille dédiée de recherche. | Zéro intersection du texte visible et de la fermeture. Aucun espace ajouté aux formulaires sans croix.<br>**Corrigé et vérifié** |
| **U03** · P1 | Mes cours, Classes, Notation, Propositions de correction<br>Saisir sansrésultatzz, tabuler jusqu’à l’action de réinitialisation puis appuyer sur Entrée. Refaire à 320 px dans le filtre de notation. | Le bouton disparaît avec la liste vide. Le focus est sur body pour les quatre pages et la notation compacte, contre course-search dans le répertoire public. Le clavier doit retrouver son point de départ. | Replacer le focus sur le champ visible ou le bouton qui rouvre le panneau mobile. Conserver le retour à la file depuis une fiche. | Valeur vide et focus sur module-search, roster-search, grading-search, grading-filter-trigger ou proposal-search.<br>**Corrigé et vérifié** |
| **U04** · P1 | Applications connectées, Mes cours, Classes, Vue d’ensemble du cours, Préparer un cours, Liens étudiants, Correction individuelle, Propositions de correction, Bibliothèque de quiz, Quiz du cours<br>Ouvrir les rubriques enseignantes avec rail déployé. Doubler le texte à 768 et 1024 px. | Le repli temporaire existant est réservé à l’accueil et la grille. À 768 px, 464 px sont consacrés au rail. Dépassement mesuré de 7 à 372 px. À 1024 px, l’éditeur de ressources dépasse de 158 px. Les actions de fin de ligne sortent de la fenêtre. | Étendre la détection de place déjà utilisée par l’accueil. Les grilles les plus contraintes doivent répondre à la place qu’il leur reste. Ne pas écrire de préférence automatique. | Largeur de page contenue, liens et champs accessibles, préférence manuelle rétablie au retour en largeur.<br>**Corrigé et vérifié** |
| **U05** · P1 | Bibliothèque de quiz<br>À 320 et 390 px, doubler le texte. Se déplacer entre Tous, Actifs et Archivés. | Les onglets non sécables restent sur une seule rangée. Le dernier est hors écran, de 138 et 68 px respectivement. Le titre de cours peut isoler le nombre de quiz de son unité. | Laisser passer les filtres à la ligne et regrouper quantité et unité. Réduire la place de la décoration lorsque le texte en a besoin. | Les trois onglets et le choix d’année tiennent, y compris au clavier.<br>**Corrigé et vérifié** |
| **U06** · P1 | Propositions de correction<br>À 320 px, doubler le texte dans une proposition et lire les quatre liens en tête. | Deux colonnes fixes. La fin de « Toutes les propositions » touche le chevron voisin. « Retour à la grille » déborde. La page gagne 22 px. | Adapter le nombre de colonnes à la largeur nécessaire au texte. Conserver les quatre destinations et leur ordre. | Aucun chevauchement ni débordement à 320 px avec texte doublé.<br>**Corrigé et vérifié** |
| **U07** · P1 | Autoriser une application, Connexion depuis une application<br>Ouvrir une demande indisponible à 320 px, texte doublé. | Le bandeau d’application empêche le retour à la ligne. Le bouton du thème dépasse de 31 px à droite. | Adapter le bandeau commun pour garder le thème atteignable sans déplacer le document. | Le bouton et le nom de l’application tiennent à 320 px.<br>**Corrigé et vérifié** |
| **U08** · P1 | Politique de confidentialité<br>À 1024 px, doubler le texte puis aller aux cookies. | Le sommaire et les 12 rem réservés aux durées sont dimensionnés par la fenêtre. La dernière colonne dépasse de 64 px. À gauche, la finalité du stockage devient très étroite. | Adapter le sommaire et les colonnes à la largeur de lecture. Conserver la relation entre finalité et durée. | Lire la durée sans déplacement latéral, avec une seule version du sommaire visible.<br>**Corrigé et vérifié** |
| **U09** · P1 | Notifications par e-mail<br>Afficher les deux liens incomplets à 320 px, texte doublé. | La largeur minimale de grille dépend du plus long mot du titre. Dépassement de 36 px à l’inscription et de 10 au retrait. | Autoriser le titre et les messages longs à revenir à la ligne dans la carte. | Deux pages sans défilement horizontal. Conserver le lien vie privée et l’accord explicite.<br>**Corrigé et vérifié** |
| **U14** · P1 | Répertoire de classe, Lecteur de cours<br>À 320 px avec texte doublé, ouvrir la classe puis Ressources complémentaires dans le lecteur. | Le statut masqué du répertoire étend le document de 15 px. Dans le lecteur le libellé et la flèche du sélecteur débordent de 28 px. Une portion de l’action de changement de rubrique sort du cadre. | Contenir le statut dans son groupe et rendre les libellés compacts sécables. Garder la destination active et l’intitulé complet. | Pas de dépassement dans le document, navigation vers chaque rubrique disponible.<br>**Corrigé et vérifié** |
| **U19** · P1 | Accueil et navigation, Lecteur de cours, Partage du cours, Barème<br>À 320 px avec texte doublé, ouvrir le thème dans l’accueil et le lecteur, puis Copier un lien et les actions d’une ligne du barème. | Les menus en portail imposent une largeur minimale de 12 à 14 rem, indépendante du contenu de la page. Le thème mesure 416 px et masque la quatrième couleur. Les menus de partage et de barème mesurent 384 px, même si le document tient sur 320 px. | Borner la largeur du menu par la fenêtre, laisser la légende de couleur se répartir et garder les quatre cibles dans la rangée. | Menu dans la largeur utile et quatre accents visibles et utilisables au clavier. Vérifier aussi le menu du compte à 320 et 390 px, les actions de barème et la copie.<br>**Corrigé et vérifié** |
| **U22** · P1 | Classes<br>Au clavier, ouvrir Nouvelle classe, Modifier la classe ou Rattacher un cours. Saisir une valeur, faire Échap puis confirmer l’abandon. Refaire en annulant la confirmation. | Dans les six essais à 320 et 1440 px, 550 ms après un abandon confirmé, le focus est sur body. La fermeture simple et le retour à la saisie fonctionnent. La suppression simultanée des deux fenêtres perd le déclencheur initial. | Conserver la commande qui ouvre la fiche et lui rendre le focus une fois les deux couches fermées si le navigateur n’a aucune autre cible. Préserver le retour au champ si la personne continue à modifier. | Pour les trois déclencheurs, les trois modes de sortie et les deux largeurs, focus sur le bouton ou sur le champ intact selon le choix.<br>**Corrigé et vérifié** |
| **U26** · P1 | Quiz du cours, Bibliothèque de quiz, Classes, Notation, Salle enseignant, Partage du cours<br>Au clavier, ouvrir Modifier la question 1 à 320 × 400 px avec texte doublé. Refaire en agrandissant après l’ouverture. | Le sélecteur Type de question est actif entre 652 et 732 px dans une fenêtre haute de 400 px. La bibliothèque de composants place le focus sans défilement. Tab puis Maj + Tab le ramènent entre 160 et 240 px, au prix d’un aller-retour. | Vérifier la cible du focus à l’entrée dans une fenêtre et lors d’un changement de sa taille. Ne la révéler que si elle est en dehors de la zone visible et préserver le contrôle choisi par la fenêtre. | Cible visible dès l’ouverture et au redimensionnement, sans détour au clavier. Vérifier également l’annulation des alertes, la fermeture, les champs en erreur et les vues qui placent déjà le focus.<br>**Corrigé et vérifié** |
| **U27** · P1 | Préparer un cours, Nouveau cours, Barème<br>Éditer le nom du cours à 390 × 844 px sur écran tactile, couper la réponse à la première sauvegarde puis rétablir le nom initial. Cliquer sur Annuler, reprendre et réessayer. | La notification commence à 755 px pour des actions à 784 px. Elle reçoit les deux clics au centre. Le survol entretient son affichage, le test initial attend 240 s. Il faut fermer le message avant de réessayer. La création et le barème utilisent la même barre basse. | Appliquer la position haute de la correction individuelle aux éditeurs avec barre d’enregistrement. Conserver la fermeture, la durée et les messages dans le formulaire. | Pendant le message, Annuler et Enregistrer sont cliquables sans le fermer. Reprendre le brouillon, réessayer et vérifier deux commandes dont une seule réussie. La position du compte reste en bas.<br>**Corrigé et vérifié** |
| **U30** · P1 | Quiz du cours<br>À 320 × 568 px, dans les quiz du cours, appuyer sur Entrée pour archiver la première ligne. Vérifier la cible au centre de Restaurer, puis après disparition de la notification. | Le bouton de 44 px est entre 493,6 et 537,6 px. La notification le couvre de 459,5 à 552 px, puis il redevient cliquable après cinq secondes. La désactivation durant l’envoi fait perdre le focus clavier. | Placer les notifications de cet espace en haut. Lorsque la réponse libère le bouton, ne lui rendre le focus que s’il le détenait et que la personne n’a pas choisi une autre cible. | Après un envoi ou un nouvel essai, Restaurer est actif, visible et cliquable dès le retour. La restauration redonne accès à Archiver. Vérifier que le nouvel essai conserve la commande initiale.<br>**Corrigé et vérifié** |
| **U10** · P2 | Bibliothèque de quiz<br>Chercher un titre absent puis combiner texte, état et année. | Le total est immuable, aucune annonce et aucune action de sortie. L’utilisateur doit identifier et défaire chaque filtre, jusqu’à trois opérations. | Rendre le nombre de résultats perceptible et offrir une seule action de remise à zéro avec retour au champ, uniquement lorsque la bibliothèque contient des quiz. | 0 sur N, une activation restaure les trois valeurs et le focus. Une bibliothèque vraiment vide reste distincte.<br>**Corrigé et vérifié** |
| **U11** · P2 | Correction individuelle, Propositions de correction, Mode soutenance, Vue d’ensemble du cours, Salle enseignant<br>Saisir une recherche unique puis sans résultat dans l’index, le choix du passage, l’atelier et le suivi de salle. | Les résultats sont remplacés sans décompte annoncé. L’oral indique la sélection, la correction garde le total et l’atelier annonce seulement l’absence de résultat. L’utilisateur au clavier doit parcourir la nouvelle liste. | Annoncer poliment les quantités filtrées, sans lire les noms, la minuterie ni modifier la sélection. Éviter les annonces en double. | Un résultat, plusieurs, aucun puis effacement sont distinguables. Aucune annonce continue hors recherche.<br>**Corrigé et vérifié** |
| **U12** · P2 | Accueil et navigation<br>Ouvrir Rechercher dans Campus, saisir Ω puis une recherche à résultat unique. | Les actions rapides sont filtrées dès le premier caractère. La requête démarre à deux caractères. Entre les deux, la liste peut être vide et muette. Le statut unique emploie « 1 résultats affichés ». | Indiquer le seuil quand aucune action ne correspond et accorder le résultat singulier. | Message dès le premier caractère sans action. Flèches, Entrée, Échap et délai réseau inchangés.<br>**Corrigé et vérifié** |
| **U15** · P2 | Bibliothèque de quiz<br>Filtrer par « Quiz fictif », consulter le quiz actif puis utiliser Précédent. | Le champ revient vide. La page conserve les filtres uniquement tant qu’elle reste montée. Le catalogue des cours conserve déjà ce contexte. | Reprendre le mécanisme de restauration d’historique de Mes cours, limité à la recherche, l’année et l’état. Ni question ni réponse dans l’historique. | Précédent retrouve la recherche et les filtres. Un accès direct démarre sans filtre.<br>**Corrigé et vérifié** |
| **U16** · P2 | Bibliothèque de quiz<br>Comparer les actions de plusieurs cartes de la bibliothèque dans la liste des liens. | Dupliquer et Consulter incluent le titre pour les aides techniques. Les actions de salle et de notation sont répétées sans nom de quiz, y compris les résultats d’archives. | Compléter les noms des liens avec le même texte masqué que leurs voisins. Garder le texte visible au début. | Chaque lien contextualisé contient l’intention visible et le titre du quiz.<br>**Corrigé et vérifié** |
| **U17** · P2 | Liens étudiants, Préparer un cours<br>Ouvrir les liens étudiants en largeur intermédiaire puis utiliser le clavier dans Préparer, section séances. | Dans les liens, le bouton copier ne passe à la ligne que sous 47 rem de fenêtre, indépendamment de la colonne. Dans l’éditeur, une vue courte exige de vérifier le défilement des champs derrière la barre d’enregistrement. | Donner la priorité à la place disponible pour copier. Garder l’enregistrement visible s’il laisse une voie de défilement vers chaque champ. | Liens utilisables sans superposition. Vérifier le début d’une séance au focus à 320 px.<br>**Corrigé et vérifié** |
| **U21** · P2 | Bibliothèque de quiz, Quiz du cours, Lecteur de cours, Accueil et navigation, Classes<br>Consulter un quiz archivé de titre long, passer de 390 à 768 px puis de 1440 × 844 à 667 × 320 sans réduire les animations. | Le contrôle de lecture seule compare deux positions en mouvement. À 667 × 320 la fenêtre couvre temporairement de −150 à 470 px, puis de 24 à 296 px. La durée de 100 ms sans propriété précise anime les dimensions et le défilement change de repère. À position stabilisée le titre et la croix sont séparés de 8 px. | Limiter la transition au fondu dans les dialogues, alertes et menus qui utilisent cette durée. Conserver les animations d’ouverture et les préférences de mouvement réduit. | Dimensions stables dès le premier relevé, sans attente supplémentaire, écart titre et fermeture positif aux cinq largeurs et contenu du code défilable.<br>**Corrigé et vérifié** |
| **U23** · P2 | Classes, Répertoire de classe<br>Parcourir les liens de classe et de cours avec Tab et examiner leurs noms et descriptions accessibles. | Le nom contrôlé contient le titre. L’effectif et l’année de la classe ainsi que la date publique du cours n’ont pas de description associée. La date ou l’effectif visibles peuvent orienter le choix avant ouverture. | Référencer les métadonnées visibles par aria-describedby. Préserver les intitulés courts pour parcourir les liens et ne pas imposer la lecture intégrale des extraits de cours. | Nom inchangé, description de la classe avec année et nombre, date de publication disponible sur le lien du cours. Aucun ajout à la projection publique.<br>**Corrigé et vérifié** |
| **U25** · P2 | Quiz du cours<br>Ouvrir Modifier la question 1 puis 2 dans un quiz éditable. Passer à 320 × 400 px et doubler le texte. Comparer à Vrai ou faux. | Les groupes de choix conservent la largeur intrinsèque du bouton Ajouter un choix. Le bord droit de la colonne de retrait est à 338 px dans les deux cas, 18 px hors écran. La variante sans ce bouton tient. | Autoriser les groupes de formulaire flexibles à rétrécir comme les groupes du barème. Préserver la cible de retrait et le contenu du libellé. | Aucun débordement horizontal du panneau pour les trois types de questions, boutons atteignables et type de question utilisable au clavier.<br>**Corrigé et vérifié** |
| **U28** · P2 | Quiz du cours, Accueil et navigation<br>Dans un cours après clôture, survoler l’icône des résultats et parcourir les icônes du rail compact. Comparer à Modifier et aux codes de salle. | Le lien a un nom explicite. La recherche d’une infobulle par son rôle échoue deux fois pendant 15 s. Le composant commun transmet la description mais ne définit pas de rôle. Les appels du calendrier, de modification et d’admission le précisent isolément. | Fournir le rôle par défaut dans la primitive commune afin de reconnaître l’aide qui apparaît au survol ou au focus. Conserver les noms spécifiques des liens et la priorité de fermeture des fenêtres superposées. | Vérifier texte et rôle sur les résultats, le rail, le calendrier, la modification et l’admission. Échap ferme l’aide et permet de garder le focus sur le lien.<br>**Corrigé et vérifié** |
| **U29** · P2 | Bibliothèque de quiz, Fin d’année et historique<br>Ouvrir une vraie salle locale, l’abandonner, archiver l’année sans suppression et suivre le lien des résultats dans la bibliothèque. | La bibliothèque affiche encore « Voir les résultats » et la page répond « Cette page n’est pas accessible ». La jointure retrouve la salle conservée. Le contrôle requireQuizRunWithContext refuse le contexte archivé. Réutiliser la liste des cours actifs masquerait aussi des salles de cours en pause ou d’autres années qui restent consultables. | Conserver le statut de la salle et ne proposer sa destination que si le contexte peut encore y accéder. Indiquer l’indisponibilité, garder Consulter et Dupliquer. Ne toucher ni à la permission ni à la salle. | Résultats liés avant archivage, indisponibilité indiquée pendant l’archive, questions consultables et lien de nouveau utilisable après réouverture de la même année.<br>**Corrigé et vérifié** |
| **U13** · P3 | Quiz du cours<br>Archiver un quiz fictif, lire la ligne à 320 px. | Dans quizRemove à 320 px, le dernier r de Restaurer est seul sur la deuxième ligne. Le bouton voisin occupe 44 px plus la gouttière. | Réduire le rembourrage de cette action ou passer à une rangée dédiée si nécessaire. Conserver le libellé et la cible. | Restaurer tient en un mot à 320 px. Les actions de reprise et de salle restent disponibles.<br>**Corrigé et vérifié** |
| **U20** · P3 | Accueil et navigation<br>Ouvrir le menu personnel du rail ou du tiroir. Lire l’identité et les actions, puis recommencer à 320 px avec texte doublé. | Le menu affiche deux fois « Espace enseignant ». Le nom complet devient « Teache… » alors que la largeur est occupée par le second libellé et les mots des actions passent à la ligne en milieu de mot. | Garder le rôle une seule fois sous le nom, permettre la lecture de celui-ci sur plusieurs lignes dans le menu et rapprocher les icônes de leurs libellés. Conserver la ligne courte du rail. | Rôle affiché une fois dans le menu, identité lisible et trois actions accessibles. Échap rend le focus à la commande.<br>**Corrigé et vérifié** |
| **U24** · P3 | Bibliothèque de quiz<br>Lire le champ vide de la bibliothèque à 320, 375, 390 et 1440 px. | La consigne de recherche occupe 323 px pour 180 px de texte disponible à 320 et 283 pour 230 à 1440. « classe » est coupé dans les deux cas. Avec une grande police, le premier mot est tronqué. | Indiquer directement les trois objets recherchés et les rendre disponibles dans la description du champ, y compris après saisie. Garder la loupe et la position du champ. | Les trois objets tiennent aux cinq largeurs mesurées à taille normale, la description reste disponible après saisie.<br>**Corrigé et vérifié** |

## Cohérence par intention

| Famille                            | Convention dominante                                                               | Variantes et décision                                                                                                                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| En-têtes et titres                 | Titre principal ample, contexte discret, action à proximité                        | Garder les marges plus courtes en correction. Corriger la place du rail et des actions en cas de texte agrandi.                                                                              |
| Créer et modifier                  | Action principale explicite, plus en début de création, crayon pour une ligne      | La création courte de cours réduit la première saisie. Un bouton textuel suffit dans un formulaire.                                                                                          |
| Retrait et suppression             | Confirmation avec conséquence, annulation et verbe précis                          | Différencier archivage réversible et suppression définitive. Garder les garanties et la récupération actuelles.                                                                              |
| Revenir                            | Flèche, lien vers la classe, retour à la grille ou navigation entre pages du cours | Le nouvel onglet public protège le travail en cours. Restaurer les filtres lors du retour dans la bibliothèque.                                                                              |
| Formulaires                        | Libellé proche, contrainte, validation et reprise                                  | La clé, le courriel, la note vide et les données de l’étudiant demandent des précisions différentes. Éviter les conseils génériques.                                                         |
| Recherches                         | Loupe et champ de recherche, total dynamique, sortie de liste vide                 | Uniformiser le retour du focus et les décomptes. Distinguer recherche distante avec seuil et filtre immédiat.                                                                                |
| Filtres et tris                    | Choix natifs, onglets par état, résumé de sélection                                | Conserver le tiroir de notation sur téléphone, les sélecteurs compacts et les tris propres à chaque tâche.                                                                                   |
| Tableaux et listes                 | Chiffres tabulaires, libellé de ligne, état et action                              | Un tableau comparatif peut défiler localement. Un bouton de navigation ne doit pas élargir le document.                                                                                      |
| Cartes et objets                   | Illustration pour reconnaître la nature du contenu, titre, repère secondaire       | Distinguer un cours ouvrable en entier d’une carte de quiz à destinations multiples. L’illustration ne porte aucune information exclusive.                                                   |
| Badges et couleur                  | Mots courts, icône ou texte en renfort                                             | Le statut métier reste lisible indépendamment de l’accent. Garder la sélection explicite du thème.                                                                                           |
| Menus et raccourcis                | Actions fréquentes nommées, commandes secondaires dans le menu                     | Les flèches parcourent les résultats, Échap referme la couche active. Les actions rapides fonctionnent avant la recherche distante.                                                          |
| Fenêtres, tiroirs et confirmations | Titre, consigne, action positive et fermeture ou annulation                        | Réserver la place de la croix, protéger les actions sur faible hauteur. Les panneaux non modaux laissent la page accessible par conception.                                                  |
| Messages et notifications          | Retour bref pour succès, erreur persistante pour reprise                           | Un état de sauvegarde ou de connexion est plus utile qu’une succession de notifications. Annoncer les résultats sans déplacer le focus.                                                      |
| Erreurs et confirmations           | Erreur récupérable près de l’action, résumé si plusieurs champs                    | Les erreurs publiques restent neutres. Les conflits privés gardent la saisie et la version disponible.                                                                                       |
| États vides                        | Expliquer l’absence et proposer une suite réaliste                                 | Un premier quiz nécessite un cours actif. Une recherche infructueuse se résout en restaurant la liste.                                                                                       |
| Chargements et lecture seule       | Action indisponible pendant l’envoi et message local                               | Une salle en cours, un brouillon non confirmé, une archive et un aperçu nécessitent des messages différents.                                                                                 |
| Iconographie                       | Loupe, plus, retour, chevron, copie, édition, visibilité et fermeture              | Garder l’œil pour consulter une archive, le crayon pour éditer, la croix pour fermer et la corbeille pour retirer. Une action de liste répétée doit préciser son objet aux aides techniques. |
| Animation                          | Transitions courtes, défilement et apparitions de couches                          | Respecter le mouvement réduit. Aucun effet ajouté. Les mesures de contraste et de focus sont faites après stabilisation.                                                                     |

## Mesures et qualification

Les quatre accents ont été sélectionnés à la souris en clair puis sombre. Rapports en sRGB calculés à partir des valeurs CSS effectives, arrondis au centième.

| Thème  | Texte sur fond | Secondaire sur fond | Accent sur carte | Texte sur bouton principal | Bord de contrôle sur fond | Destructif sur carte |
| ------ | -------------- | ------------------- | ---------------- | -------------------------- | ------------------------- | -------------------- |
| Clair  | 13,85          | 6,22                | 5,52 à 6,18      | 5,52 à 6,18                | 3,38                      | 6,63                 |
| Sombre | 15,27          | 9,40                | 7,89 à 8,48      | 8,01 à 8,43                | 5,83                      | 9,07                 |

- Le focus stable sur les champs et boutons mesurés est un contour de 2 px. Les cases de 20 px ont une extension de cible de 12 px de chaque côté et un libellé associé. Le texte de 22 px de hauteur de « Points » est un libellé, pas une cible isolée.
- Échap a remis le focus au déclencheur dans 12 essais sur 12, dont 11 ouvertures de couche et une action d’archivage en ligne. Même contrôle par clic extérieur, sans assimiler le clic sur le fond à une obligation de retour clavier. Ctrl + K, flèches et Échap testés dans les espaces enseignant et lecteur.
- Axe signale les intitulés enrichis. Comparaison du texte et du nom accessible pour Rechercher et son raccourci décoratif, le compte et son rôle, les cartes de classe ou cours avec descriptifs et l’index de questions. Les mots d’action, le nom utile ou l’énoncé restent présents. Ne pas injecter la totalité des descriptions ni le raccourci dans chaque nom. Le menu de thème en portail est signalé hors région. Son groupe et ses choix sont nommés. Une vérification vocale sur appareil reste utile.
- Après ouverture d’une section du barème, axe relève une surface visible de 7,8 px pour le retour, au bord supérieur du défilement. En lui rendant le focus, le bouton retrouve sa position à 110,7 px et reçoit le pointage. Il ne s’agit pas d’une cible de 7,8 px en permanence. Garder le retour et le focus sur le champ demandé.
- Les déclarations CSS de mouvement réduit, les états sélectionnés, désactivés et en attente et les copies longues sont inclus dans la revue. Les libellés importants priment sur un alignement rigide. Aucun ajustement de couleur, de police ou de décoration sans défaut démontré.

## Journal des vérifications

1. Cartographie et relevé sur l’état de travail initial. Aucun changement de code pendant ce relevé. Les 87 cas comprennent les 30 entrées, les quatre erreurs applicatives et les variantes explicitement nommées dans le tableau. La confirmation d’archivage des quiz est un retour de statut, et le paramètre de notation d’un quiz déjà associé n’ouvre pas d’assistant.
2. Les recherches réinitialisées affichaient body comme élément actif dans cinq essais enseignants. Après le premier lot, les quatre champs ont la valeur vide, le focus est sur le bon contrôle, y compris le déclencheur du filtre de notation à 320 px. Le répertoire public garde son comportement.
3. Les hauteurs des fenêtres de création et de copie à 320 × 400 px avec texte doublé sont bornées de 32 à 368 px. Elles gardent respectivement 524 et 844 px de défilement interne. Les zones de fermeture ne recouvrent plus le texte dans les cas mesurés. Les formulaires de classe sans croix conservent leur en-tête et leur annulation.
4. Deux tests de départ reposaient sur des hypothèses obsolètes. La simulation de panne injectait deux fois le paramètre url et cherchait une ancienne projection et un ancien appel du lecteur. Le test du brouillon laissait le temps à la sauvegarde automatique de réussir avant d’attendre la confirmation de sortie. Ajustement des seules simulations pour reproduire une panne et un brouillon non envoyé, sans toucher à la sauvegarde ou aux données publiées.
5. Les 25 cas de débordement relevés avec la taille de texte doublée dans la série des gabarits ne se reproduisent plus dans cette même série. Cette mesure est distincte du débordement de la page à taille normale. Les sous-vues en portail restent à vérifier à part. Les 25 mesures complémentaires des menus incluent les flèches, Début, Fin et le retour par Échap. À 320 px avec texte doublé, les menus d’apparence et de compte tenaient auparavant sur 416 et 448 px. La limite mesurée est désormais de 288 px.
6. Sur les panneaux de faible hauteur, l’en-tête et le pied pouvaient occuper toute la place. Le contenu central peut maintenant défiler avec le panneau. Le parcours des douze copies et de la fermeture des codes a été refait. Une rotation vers 667 × 320 laisse la fenêtre de consultation dans la zone de 24 à 296 px, avec au moins 8 px entre le titre et la fermeture. La transition d’opacité est maintenue.
7. Les 18 vérifications des fiches de classe croisent trois déclencheurs, deux tailles et trois issues. Continuer conserve les valeurs et rend le champ actif. Fermer ou abandonner revient au déclencheur. La création depuis une année vide a aussi été testée. Les trois types de questions tiennent dans leur panneau. À 320 × 400, le premier sélecteur reste entre 160 et 240 px avec texte doublé avant ou après ouverture. Deux frappes de rattrapage ont disparu.
8. La bibliothèque restaure les trois filtres avec Précédent. Une seule action réinitialise la recherche, l’année et l’état. Le libellé de recherche tient dans les 180 px disponibles à 320 px et son indication reste associée après saisie. Dans la recherche globale, une lettre insuffisante déclenche une indication. Les essais de réponse lente, de résultat unique, de panne puis de reprise conservent la requête.
9. En cas d’échec d’enregistrement à 390 × 844, le centre des deux boutons du cours est à nouveau cliquable malgré la notification. Le message commence à 16 px au lieu de 755 px. Le message intégré reste présent et le brouillon peut être repris. La position basse est conservée sur le compte. La notification haute occupe temporairement l’en-tête et peut se fermer au clavier.
10. L’infobulle de résultats suit le comportement de Modifier, des codes individuels et du calendrier. Le parcours des six liens du rail au clavier est vérifié. Lorsqu’une aide est ouverte en même temps que le panneau de salle, Échap ferme d’abord l’aide. Le prochain appui ferme le panneau et rend le focus à la ligne.
11. Le parcours d’année a été reproduit avec une salle abandonnée avant le démarrage. Avant archivage, la bibliothèque ouvre la salle. Lors de l’archivage sans suppression, l’ancienne destination mène à la page d’accès refusé. Après correction, l’état de la salle est affiché et le lien est omis tant que le contexte est archivé ou détaché. La consultation des questions reste disponible. Un cours simplement mis en pause conserve son lien de résultats. Après confirmation « Année active », le lien mène à la même salle. La projection privée garde les mêmes champs nullables. Aucun changement de contrôle d’accès, de commande, de schéma, de calcul, de suppression ou d’API publique.

12. Les deux séries complémentaires à 320 × 568 px couvrent les 87 états du registre. Sur 86 de ces états, 988 arrêts de tabulation et 1 150 survols ont été observés, sans dépassement horizontal du document. La lecture immédiate après Tab plaçait parfois les liens d’évitement en dehors de l’écran. En attendant le rendu de deux images et en tenant compte des fragments de texte sur plusieurs lignes, 197 contrôles sur 29 états dont l’aide de connexion ont été visibles et atteignables. Ces deux séries se recouvrent. Les centres des commandes de quiz masqués après archivage ont donné lieu à U30.
13. Lors d’une reprise du dernier scénario, la création des données fictives a échoué avant l’ouverture de la vue. L’essai repris crée le quiz avant l’activation et évite les données de soutenance sans lien avec la vérification. La confirmation apparaît entre 16 et 108,5 px, le centre du bouton Restaurer reçoit le clic et ce bouton conserve le focus. Après simulation de la perte de réponse, le même identifiant de commande est réutilisé. La restauration rend le focus à Archiver. Les deux états de publication restent couverts.

### Contrôles de non-régression

Les tests navigateur utilisent le lanceur du projet et des données fictives. Les premières mesures et les reprises ont été faites par lots, avec un serveur isolé par test. Les copies instrumentées des spécifications enregistrent seulement les chemins et lignes Svelte des éléments rendus et certains types d’événements. Les sondes spécifiques ne s’ajoutent pas au nombre de tests du dépôt.

- La série principale de 250 scénarios a compté 246 réussites et quatre échecs. Les quatre cas ont été rejoués après diagnostic. Les erreurs applicatives et le test du tableau de critères exigeaient une actualisation des tests. La rotation de l’archive et la notification sur les actions du cours étaient deux défauts visibles. Le test du tableau ouvre désormais la section qui contient réellement l’en-tête attendu.
- La première tentative à quatre processus a rencontré un verrou SQLite et a été interrompue. La reprise complète s’est faite à deux processus. Une soutenance avec planning et la préparation du bilan annuel ont été reprises séparément. La classe complète de test est préparée avant l’ouverture de la session, comme dans le scénario mobile. Le cas annuel inclut un effectif de 1 012 étudiants fictifs.
- Les nouveaux scénarios vérifient les filtres et la navigation arrière, ainsi que l’indisponibilité temporaire de la salle. Les autres ajouts renforcent la couverture de la touche Échap, du focus, des questions, du dernier code de salle et des gabarits existants. Un contrôle négatif attend la réponse réelle du serveur avant de vérifier la réouverture, puisque le bouton change déjà de nom pendant l’envoi.
- Les tests unitaires et Worker ont été relancés après U29. Après U30, les contrôles portent sur le scénario d’archivage et les parcours voisins, les types, la compilation, ESLint et le formatage des fichiers concernés. Les vérifications de types et de compilation utilisent une copie locale du code sans fichiers d’environnement, avec les dépendances épinglées. La génération nécessaire à la vérification utilise le fichier vide prévu par le dépôt. Aucun envoi ni déploiement. Le contrôle Svelte des 34 fichiers de composants et de pages modifiés n’a signalé aucune erreur. Les suggestions sans lien avec les problèmes observés n’ont pas motivé de refonte.

### Bilan des commandes

| Commande                                           | Résultat                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `rtk pnpm test:unit --run --maxWorkers=1`          | 2 018 tests réussis dans 148 fichiers                                                            |
| `rtk pnpm test:worker`                             | 27 réussis, aucun ignoré                                                                         |
| `pnpm test:browser --list`                         | 252 tests dans 85 fichiers, deux de plus qu’au départ                                            |
| `pnpm test:browser` avec les sélections ci-dessous | 252 sur 252 à la dernière exécution de chaque scénario. Les répétitions ne sont pas additionnées |
| `pnpm check:browser`                               | Types des tests valides                                                                          |
| `pnpm check`                                       | Aucune erreur ni alerte Svelte, contrôle TypeScript réussi                                       |
| `rtk pnpm lint`                                    | Prettier et ESLint réussis                                                                       |
| `pnpm build`                                       | Adaptateur Cloudflare terminé, avertissement de taille décrit plus bas                           |
| `patch --dry-run -p1`                              | Application à blanc du correctif sur la copie initiale réussie                                   |

La suite complète initiale et les reprises ciblées ont traversé plusieurs états successifs du code. Ce bilan ne correspond pas à un passage unique de toute la suite sur le dernier état. Pour une reprise indépendante, utiliser `pnpm test:browser --workers=1`. Pour les deux nouvelles régressions, utiliser `pnpm test:browser quiz-library.spec.ts`. Les configurations de mesure ci-dessous sont locales au dossier d’audit ignoré par le dépôt. Les lignes de tests sont celles du moment de leur exécution.

<details>
<summary>Commandes de navigation et de reprise exécutées</summary>

```sh
pnpm test:browser -c .playwright-mcp/ux27/config.ts sweep.spec.ts --output=.playwright-mcp/ux27/before
pnpm test:browser -c .playwright-mcp/ux27/config.ts edge.spec.ts more.spec.ts --output=.playwright-mcp/ux27/probing
pnpm test:browser -c .playwright-mcp/ux27/config.ts measure.spec.ts --output=.playwright-mcp/ux27/measure
pnpm test:browser -c .playwright-mcp/ux27/suite.ts --workers=2 --output=.playwright-mcp/ux27/suite
pnpm test:browser quiz-library.spec.ts student-navigation.spec.ts errors.spec.ts home-responsive.spec.ts studio-teaching.spec.ts studio-assessment.spec.ts -g 'quiz filters survive|student navigation opens|error boundaries|home calendar, search|proposal search can recover|class directory, roster' --reporter=list --output=.playwright-mcp/ux27/focused
pnpm test:browser quiz-library.spec.ts -g 'quiz filters survive|the teacher distributes' --reporter=list --output=.playwright-mcp/ux27/quizcheck2
pnpm test:browser -c .playwright-mcp/ux27/replay.ts --project=desktop --workers=1 --output=.playwright-mcp/ux27/replay action-feedback.spec.ts:37 annual-summary.spec.ts:286 calendar-subscription.spec.ts:12 mcp-consent-groups.spec.ts:6 correction-reliability.spec.ts:22 course-autosave.spec.ts:4 course-reader.spec.ts:230 grading-desk.spec.ts:116 grading-integration.spec.ts:18 grading-responsive.spec.ts:38 oral-defense.spec.ts:115 oral-defense.spec.ts:276 proposal-comparison.spec.ts:108 public-course-presentation.spec.ts:548 public-course-presentation.spec.ts:631 publication.spec.ts:209 quiz-email.spec.ts:6 quiz-email.spec.ts:98 quiz-library.spec.ts:11 quiz-library.spec.ts:51 quiz-library.spec.ts:129 quiz-library.spec.ts:201 quiz-library.spec.ts:249 quiz-student.spec.ts:485 quiz-student.spec.ts:1064 quiz-teacher.spec.ts:375 rubric-validation-recovery.spec.ts:11 student-navigation.spec.ts:76 teaching-form-feedback.spec.ts:25
pnpm test:browser annual-summary.spec.ts:286 oral-defense.spec.ts:276 quiz-library.spec.ts:129 studio-teaching.spec.ts public-directory-identity.spec.ts home-responsive.spec.ts:118 --reporter=list --output=.playwright-mcp/ux27/retries --workers=1
pnpm test:browser annual-summary.spec.ts:286 table-row-navigation.spec.ts --reporter=list --output=.playwright-mcp/ux27/latest --workers=1
pnpm test:browser quiz-library.spec.ts:51 quiz-library.spec.ts:11 studio-teaching.spec.ts home-responsive.spec.ts:187 --reporter=list --output=.playwright-mcp/ux27/checksLast --workers=1
pnpm test:browser preparation-publication-refinements.spec.ts:236 notifications.spec.ts precision-calendar.spec.ts action-feedback.spec.ts:98 action-feedback.spec.ts:131 module-short-creation.spec.ts:61 quiz-teacher.spec.ts:240 --reporter=list --output=.playwright-mcp/ux27/finalOne
pnpm test:browser -c .playwright-mcp/ux27/replay.ts --project=desktop --workers=1 --output=.playwright-mcp/ux27/plus annual-summary.spec.ts:286 annual-summary.spec.ts:422 oral-defense.spec.ts:50 oral-defense.spec.ts:228 rubric-planning-polish.spec.ts:6 rubric-points.spec.ts:154 rubric-points.spec.ts:261 publication.spec.ts:118 quiz-library.spec.ts:142 quiz-teacher.spec.ts:43 quiz-teacher.spec.ts:240 public-course-presentation.spec.ts:780 precision-calendar.spec.ts:10 quiz-email.spec.ts:78
pnpm test:browser quiz-library.spec.ts quiz-teacher.spec.ts:207 --reporter=list --output=.playwright-mcp/ux27/closing
pnpm test:browser -c .playwright-mcp/ux27/replay.ts --project=desktop --workers=1 --output=.playwright-mcp/ux27/coverage annual-summary.spec.ts:120 errors.spec.ts:13 module-short-creation.spec.ts:61 oral-defense.spec.ts:18 proposal-comparison.spec.ts:175 publication-association.spec.ts:6 publication.spec.ts:407 quiz-student.spec.ts:1064 remote-access.spec.ts:56
pnpm test:browser -c .playwright-mcp/ux27/config.ts sweep.spec.ts --output=.playwright-mcp/ux27/after
pnpm test:browser -c .playwright-mcp/ux27/config.ts more.spec.ts --output=.playwright-mcp/ux27/probeAfter
pnpm test:browser -c .playwright-mcp/ux27/config.ts measure.spec.ts --output=.playwright-mcp/ux27/measureAfter
pnpm test:browser -c .playwright-mcp/ux27/config.ts panelsAfter.spec.ts --output=.playwright-mcp/ux27/panelsAfter
pnpm test:browser -c .playwright-mcp/ux27/config.ts finalMenus.spec.ts --output=.playwright-mcp/ux27/finalMenus
pnpm test:browser -c .playwright-mcp/ux27/config.ts ux27/classRetest.spec.ts ux27/questionRetest.spec.ts --output=.playwright-mcp/ux27/retouched
pnpm test:browser -c .playwright-mcp/ux27/config.ts ux27/fresh.spec.ts --output=.playwright-mcp/ux27/latestUI
pnpm test:browser -c .playwright-mcp/ux27/config.ts ux27/independent.spec.ts:154 ux27/tipValidation.spec.ts ux27/extended-quiz-teacher.spec.ts:375 --output=.playwright-mcp/ux27/verifyEnd
pnpm test:browser -c .playwright-mcp/ux27/config.ts ux27/life.spec.ts:127 --timeout=125000 --output=.playwright-mcp/ux27/lifeFinal
pnpm test:browser -c .playwright-mcp/ux27/config.ts ux27/lastView.spec.ts --timeout=125000 --output=.playwright-mcp/ux27/lastView
pnpm test:browser -c .playwright-mcp/ux27/config.ts ux27/mail.spec.ts --timeout=85000 --output=.playwright-mcp/ux27/mail2
pnpm test:browser -c .playwright-mcp/ux27/config.ts ux27/narrowsweep.spec.ts ux27/narrowmore.spec.ts --workers=2 --output=.playwright-mcp/ux27/narrow
pnpm test:browser -c .playwright-mcp/ux27/config.ts ux27/paint.spec.ts --timeout=210000 --output=.playwright-mcp/ux27/paint
pnpm test:browser -c .playwright-mcp/ux27/config.ts ux27/eventEnd.spec.ts --timeout=120000 --output=.playwright-mcp/ux27/eventEnd
pnpm test:browser -c .playwright-mcp/ux27/config.ts ux27/eventEnd.spec.ts --timeout=120000 --output=.playwright-mcp/ux27/eventFinal
pnpm test:browser quiz-teacher.spec.ts:207 quiz-library.spec.ts:51 quiz-teacher.spec.ts:247 notifications.spec.ts preparation-publication-refinements.spec.ts:236 --reporter=list --output=.playwright-mcp/ux27/endReplay
```

</details>

### Limites et décisions

- **Exploration partielle** pour la preuve d’activation individuelle de tous les contrôles. Les variantes conditionnelles, les délégations de clic, les composants sans élément propre, le rendu côté serveur, les portails et les répétitions de ligne empêchent d’associer chaque geste à une ligne source unique. Les indicateurs de l’annexe permettent de cibler les reprises sans compter une simple visite comme interaction. Les tests de parcours complètent les traces. Ils ne constituent pas une preuve du survol et de l’activation de chaque instance.
- **Bloqué avec justification** pour une lecture vocale sur VoiceOver, NVDA ou TalkBack, le clavier logiciel réel et les appareils physiques. Seuls Chrome et l’émulation tactile ont servi à ces mesures. Le rétrécissement du viewport et le doublement du texte ne valident pas tous les modes de zoom du navigateur ou du système. Aucun autre moteur n’a été certifié. Seule la langue française de l’application a été évaluée, y compris les textes longs, les accents et les contenus de code.
- **Bloqué avec justification** pour les effets réels sur une identité externe, un agenda distant, les e-mails et les données de production. Les retours, annulations, erreurs et reprises sont simulés ou locaux conformément au périmètre. Pas de paiement ou de traduction intégrée à tester dans ces routes. Le module de consignes better-motion n’était pas disponible. Le mouvement réduit et les transitions ont été contrôlés directement.
- Les alertes axe détaillées plus haut restent visibles dans les mesures. Vérifier les commandes vocales sur les cartes et leurs descriptions, le thème en portail, puis la cible de retour du barème sur matériel réel. Aucune déclaration de conformité WCAG 2.2 AA.
- Aucune décision produit nécessaire pour les corrections effectuées. Autoriser la lecture d’une salle après archivage exigerait un choix distinct sur l’accès et la conservation. Le refus actuel est maintenu. L’avertissement de compilation à suivre concerne la taille de fichiers JavaScript générés au-delà de 500 ko après minification. Une modification du découpage nécessiterait des mesures de performance séparées.
- Les modifications locales préexistantes recoupent les pages et tests concernés. Le correctif séparé permet de relire uniquement cet audit. Aucun commit mêlant les interventions, aucun push et aucune publication.

### Points de reprise par type de contrôle

Les repères non instrumentés de l’annexe comprennent des variantes de repli, des enfants sans élément propre et des situations métier rares. Les libellés, conditions de rendu et actions ont été relus dans les sources. Les étapes ci-dessous précisent ce qui reste à isoler pour obtenir une preuve par cible. Elles ne constituent pas une nouvelle liste de défauts.

| Famille                             | Condition à isoler                                                                                                                                  | Preuve à compléter                                                                                                                                                                                                                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accueil, accès et calendrier        | Invitation à reprendre, erreur de synchronisation, séance liée, compte sans cours                                                                   | Rattacher le nouvel essai, le renvoi aux applications, l’ouverture du cours et la création initiale à leurs lignes.                                                                                                                                        |
| Classes, cours et atelier           | Aucun cours rattachable, changement concurrent de classe, effacement à reprendre, classe sans séance, plus de trois références                      | Distinguer les entrées vides des listes filtrées. Suivre le lien « Tout voir », les renvois et les retraits de contenu dans un brouillon fictif.                                                                                                           |
| Année et notation                   | Consultation d’un document historique, historique en erreur, grille non configurée, grille périmée ou finalisée, file dépassant la première tranche | Distinguer la reprise des données, le retour au tableau, la pagination des corrections, le conflit de politique et le rafraîchissement avant export.                                                                                                       |
| Soutenances et propositions         | Réponse perdue sur un report, planning concurrent, proposition sans file disponible, conflit portant sur une seule valeur                           | Rapprocher les options de réconciliation, de choix de groupe et de sortie avec la cible interne des boutons composés.                                                                                                                                      |
| Publication, cours et textes légaux | Aperçu sans JavaScript, cours avec plusieurs contextes, liens internes ou externes, retour aux devoirs, sommaire compact                            | Les dépliages et ancres ont des preuves de parcours. Les contrôles côté serveur n’exposent pas toujours de ligne Svelte. Ne pas suivre les destinations privées réelles pour établir cette preuve.                                                         |
| Quiz                                | Première création, classe multiple, conflit d’archive, participant tardif, nouvel essai d’invitation, délai additionnel ou reconnexion              | Séparer les commandes conditionnelles du déclencheur du panneau. Quatre essais simulés d’inscription et de retrait ont vérifié l’attente, l’erreur, la reprise et la double activation. Le rendu de secours après un envoi sans JavaScript reste à isoler. |
| Primitives                          | Composants non instanciés, portails et regroupements sans élément propre                                                                            | Comparer les cibles natives dans l’arbre d’accessibilité de l’appareil avec la ligne du déclencheur. Distinguer les variantes non utilisées des défauts de couverture.                                                                                     |

## Modifications locales

Comparaison avec les fichiers présents à l’ouverture de l’audit. Les travaux antérieurs et le présent registre sont exclus de ce décompte. Le correctif séparé reprend ce périmètre et a été testé à blanc sur la copie de départ.

<!-- prettier-ignore -->
| Fichier | Lignes ajoutées | Lignes retirées |
|---|---:|---:|
| `src/lib/client/dialog-focus.ts` | 22 | 0 |
| `src/lib/components/ActionToaster.svelte` | 8 | 2 |
| `src/lib/components/auth/ApplicationAccess.svelte` | 1 | 0 |
| `src/lib/components/grading/CorrectionIndex.svelte` | 1 | 0 |
| `src/lib/components/grading/GradeGrid.svelte` | 1 | 0 |
| `src/lib/components/grading/OralRoster.svelte` | 1 | 0 |
| `src/lib/components/grading/ProposalReview.svelte` | 1 | 0 |
| `src/lib/components/grading/ProposalReviewDraft.svelte` | 4 | 1 |
| `src/lib/components/grading/ProposalScore.svelte` | 8 | 0 |
| `src/lib/components/legal/LegalPage.svelte` | 4 | 2 |
| `src/lib/components/publication/PublicCourse.svelte` | 1 | 0 |
| `src/lib/components/quizzes/QuizAdmissionCards.svelte` | 1 | 1 |
| `src/lib/components/quizzes/QuizDraftWorkspace.svelte` | 7 | 4 |
| `src/lib/components/quizzes/QuizEmailSignupDialog.svelte` | 2 | 2 |
| `src/lib/components/quizzes/QuizTeacherRoom.svelte` | 2 | 1 |
| `src/lib/components/shared/SearchDialog.svelte` | 1 | 0 |
| `src/lib/components/teacher/ModuleLibrary.svelte` | 1 | 0 |
| `src/lib/components/teacher/TeacherNavigation.svelte` | 6 | 7 |
| `src/lib/components/teacher/ThemeSwitcher.svelte` | 9 | 4 |
| `src/lib/components/teacher/WorkspaceCommands.svelte` | 5 | 1 |
| `src/lib/components/teaching/ClassRoster.svelte` | 6 | 2 |
| `src/lib/components/teaching/ClassesWorkspace.svelte` | 30 | 10 |
| `src/lib/components/teaching/TeacherWorkspace.svelte` | 4 | 4 |
| `src/lib/components/ui/alert-dialog/alert-dialog-content.svelte` | 3 | 1 |
| `src/lib/components/ui/dialog/dialog-content.svelte` | 10 | 2 |
| `src/lib/components/ui/dropdown-menu/dropdown-menu-content.svelte` | 1 | 1 |
| `src/lib/components/ui/form/form-fieldset.svelte` | 1 | 1 |
| `src/lib/components/ui/sheet/sheet-content.svelte` | 2 | 1 |
| `src/lib/components/ui/sheet/sheet-header.svelte` | 6 | 1 |
| `src/lib/components/ui/tooltip/tooltip-content.svelte` | 1 | 0 |
| `src/routes/classes/[classId]/+page.svelte` | 8 | 2 |
| `src/routes/enseignant/modules/[moduleId]/atelier/+page.svelte` | 3 | 0 |
| `src/routes/enseignant/quiz/+page.server.ts` | 4 | 1 |
| `src/routes/enseignant/quiz/+page.svelte` | 63 | 11 |
| `src/routes/enseignant/vue-etudiante/+page.svelte` | 2 | 1 |
| `src/routes/layout.css` | 11 | 0 |
| `src/routes/notifications/[action]/+page.svelte` | 1 | 1 |
| `tests/browser/annual-summary.spec.ts` | 1 | 1 |
| `tests/browser/errors.spec.ts` | 3 | 4 |
| `tests/browser/home-responsive.spec.ts` | 1 | 0 |
| `tests/browser/quiz-library.spec.ts` | 107 | 1 |
| `tests/browser/quiz-teacher.spec.ts` | 9 | 2 |
| `tests/browser/student-navigation.spec.ts` | 2 | 0 |
| `tests/browser/studio-assessment.spec.ts` | 1 | 0 |
| `tests/browser/studio-teaching.spec.ts` | 14 | 0 |
| `tests/browser/table-row-navigation.spec.ts` | 4 | 0 |

## Deuxième passe sur les parcours

Cette passe part des 30 corrections ci-dessus. Les mesures précédentes décrivent le premier lot. Les parcours portent les mêmes numéros, dans l’ordre du tableau « Parcours et contrôles croisés ». Chrome 159, données fictives et serveur local isolé par test. Les cinq scénarios du catalogue et de la recherche dans un cours passent avant intervention. Les essais complémentaires dans le navigateur reproduisent les détours suivants. Les constats sont consignés avant de toucher à l’interface.

<!-- prettier-ignore -->
| Écart et parcours | Reproduction et observation avant correction | Effet et cause | Recommandation et critère de contrôle | État |
|---|---|---|---|---|
| U31 · P1 · 16 | Sur trois questions, passer la première, ouvrir le bilan, choisir la première. Deux « Suivante » puis « Vérifier mes réponses » pour retrouver le bilan. | Le bouton n’existe que sur la dernière question. Perte de temps pendant une épreuve chronométrée. | Retrouver le bilan en une action après relecture. Conserver la navigation, le contrôle des sauvegardes et la confirmation finale. | Corrigé et vérifié |
| U32 · P1 · 17, 18, 21 | Chercher Moreau dans la grille ou par évaluation, ouvrir la correction puis revenir. Le champ est vide, même avec le lien de retour. | La liste est démontée. Il faut recomposer son groupe après chaque fiche. | Reprendre la recherche et la taille de liste dans la même file, sans nom dans l’URL ni stockage persistant. Libérer les filtres à la sortie et respecter la fiche de retour. | Corrigé et vérifié |
| U33 · P2 · 06 à 08, 12, 14 et 15, 17 à 21 | Dans la classe « lea » donne 0 sur 12. Dans le répertoire « demo » donne 0 sur 1. Dans les propositions « Aline Projet » donne zéro. Tester aussi les espaces autour du nom dans la grille. | Comparaisons différentes, sensibles aux accents, aux espaces et à l’ordre. Le contenu paraît absent. | Reconnaître tous les mots sans imposer leur ordre dans les listes locales. Respecter les périmètres, les filtres et les identifiants. | Corrigé et vérifié |
| U34 · P2 · 08, 12 | Chercher « web » dans la classe publiée ou « quiz » dans l’atelier, ouvrir un résultat, revenir par l’historique. Les deux champs sont vides. | L’historique ne restaure que la route. | Rétablir le champ et les résultats au retour sans modifier les liens. | Corrigé et vérifié |
| U35 · P2 · 07, 14, 20 | Dans Mes cours, choisir B2 et web. Dans la bibliothèque, choisir Actifs et lire. Dans la file de propositions, combiner texte et état. | La remise à zéro commune apparaît uniquement à zéro résultat. Il faut annuler chaque critère. | Une action pour les filtres combinés, focus au champ, sans doublon dans l’état vide. | Corrigé et vérifié |
| U36 · P2 · 15 | Ouvrir les codes individuels. Douze lignes fictives, aucun champ de recherche. | Le défilement et la comparaison visuelle ralentissent la distribution et rendent les homonymes difficiles à distinguer. | Filtrer par nom ou repère sans transmettre la recherche. Ne conserver que les personnes non admises et vider le champ à la fermeture. | Corrigé et vérifié |
| U37 · P2 · 19 | Cocher Alix, chercher Noé. Le compteur reste à un mais le nom d’Alix disparaît de la vue. | Impossible de vérifier tout le groupe sans annuler la recherche. | Rendre les noms choisis visibles avant ouverture, même si les lignes sont hors filtre. Conserver le choix manuel. | Corrigé et vérifié |
| U38 · P2 · 06, 17 | Depuis Cours associés, la ligne ouvre le planning. La grille oblige à passer par ce détour ou à retrouver le bon contexte dans Notation. À vide, la grille renvoie à la liste générique. | Les liens ne réutilisent pas la classe connue. | Accéder en une action à la grille du cours et de la classe. Depuis la grille vide, retrouver la classe concernée. Préserver le planning et les choix explicites. | Corrigé et vérifié |
| U39 · P2 · 03 | Ouvrir un mois éloigné sans prochaine séance. Seules les flèches mensuelles sont présentes. | Le retour au mois courant coûte une activation par mois. | Revenir en une action au mois de Paris. Garder la prochaine séance, le clavier et la vue compacte. | Corrigé et vérifié |
| U40 · P2 · 11 | Ouvrir Liens étudiants. La liste regroupe les pages par classe, sans filtre. | Sur plusieurs classes, le repérage du bon lien demande de relire les intitulés. | Filtrer les listes multiples par cours, classe et année. Préserver la copie distincte des deux liens et le cas d’un seul cours. | Corrigé et vérifié |

Trois constats supplémentaires ont été reproduits dans la recherche rapide pendant la vérification des parcours du compte et de la fin d’année.

<!-- prettier-ignore -->
| Écart et parcours | Reproduction et observation avant correction | Effet et cause | Recommandation et critère de contrôle | État |
|---|---|---|---|---|
| U41 · P2 · 02 à 05, 17, 22 | Dans la commande de recherche, saisir « fin d'année », « mon atelier », « calendrier école », « codex », « activité récente », « nom et prénom » ou « notes ». Aucune des sept saisies ne donne d’action. | La liste n’emploie pas les mots des écrans et s’arrête aux pages parentes. | Rejoindre la section demandée par son nom. Conserver les dix entrées à vide et les protections du profil et du calendrier. | Corrigé et vérifié |
| U42 · P2 · 03, 04, 14 | Chercher « profil » ou « bibliothèque ». « Aucun résultat » s’affiche en même temps que l’action correspondante. | Le message ignore les actions disponibles et peut inciter à abandonner. | Annoncer les actions proposées quand aucune fiche ne correspond. Garder l’aide à zéro résultat et la reprise en cas d’erreur. | Corrigé et vérifié |
| U43 · P3 · 12, 25 | Sur un navigateur déclarant Win32, observer le bouton de recherche. Il affiche ⌘ K malgré la disponibilité de Ctrl K. | Le repère visuel est fixe sur les deux en-têtes. | Indiquer la touche adaptée et conserver les deux combinaisons. | Corrigé et vérifié |
| U44 · P1 · 02, 05 | Pendant la validation de U41, ouvrir le calendrier puis l’activité depuis la même page. La vue défile, mais le focus reste sur le calendrier. | Le retour automatique au déclencheur annule le focus sur le titre ciblé. | Comme dans le lecteur étudiant, restaurer le déclencheur à l’annulation et laisser la navigation cibler le titre après activation. Contrôler les ancres successives au clavier. | Corrigé et vérifié |

### Choix par parcours

Les étapes de consentement, de validation ou qui ont un effet durable restent explicites. Une navigation qui affiche une information peut être raccourcie sans déclencher l’action qui suit.

<!-- prettier-ignore -->
| N° | Intention | Décision |
|---|---|---|
| 01 | Activer et se reconnecter | Garder l’invitation, la clé et le retour autorisé. Aucun renseignement déjà connu à ressaisir. |
| 02 | Donner ou retirer un accès | U41 et U44. Conserver la lecture des droits et la décision distincte de révocation. |
| 03 | Retrouver une séance | U39, U41 et U42. La prochaine séance ouvre déjà son atelier ou son horaire. |
| 04 | Modifier son profil | U41 et U42. Garder Annuler et Enregistrer au même niveau et la protection des changements. |
| 05 | Connecter le calendrier | U41 et U44. Conserver le choix explicite des associations ambiguës. |
| 06 | Préparer une classe | U33 et U38. L’import en lot et la décision par doublon restent disponibles. |
| 07 | Créer et retrouver un cours | U33 et U35. Un titre suffit déjà pour créer. Garder l’éditeur complet. |
| 08 | Préparer et reprendre | U33 et U34. Conserver l’accès au champ exact et les gardes de brouillon. |
| 09 | Construire le barème | Conserver l’index, le sélecteur compact et une seule validation du brouillon. |
| 10 | Publier et actualiser | Maintenir l’aperçu et le contrôle de classe avant publication. Le retrait demeure séparé. |
| 11 | Partager un lien | U40. Garder les adresses de classe et de cours distinctes. |
| 12 | Lire et retrouver une remise | U33, U34 et U43. Garder l’accès direct aux remises et les filtres des supports. |
| 13 | Gérer l’inscription aux quiz | Conserver l’unique adresse, le consentement volontaire et le retrait. |
| 14 | Préparer un quiz | U33, U35 et U42. Confirmer le destinataire d’une copie évite de préparer le mauvais cours. |
| 15 | Piloter la salle | U33 et U36. Garder l’appel, le lien manuel et la confirmation de clôture. |
| 16 | Répondre et se relire | U31. Aucune soumission par simple navigation. |
| 17 | Parcourir la notation | U32, U33, U38 et U41. Ne pas modifier le choix du contexte enregistré. |
| 18 | Corriger | U32 et U33. Conserver les commandes de fiche suivante et la distinction entre vide et zéro. |
| 19 | Constituer une soutenance | U33 et U37. Préserver le passage individuel, le groupe, le planning et les brouillons. |
| 20 | Relire des propositions | U33 et U35. « Toutes les propositions » reste un retour à la file entière. |
| 21 | Finaliser et exporter | U32 et U33. Le filtre de travail ne change jamais le PDF de classe. |
| 22 | Changer d’année | U41. Conserver le choix de l’année, l’archive, l’export et la confirmation de clôture. |
| 23 | Lire les informations légales | Garder les ancres et le sommaire compact. |
| 24 | Récupérer après une erreur | Garder les retours sûrs et la reprise de saisie sans nouvelle écriture implicite. |
| 25 | Changer de format et de mode de saisie | U43. Rejouer les raccourcis sur écran étroit et vérifier le retour du focus. |

### Vérifications de la deuxième passe

Sur les 25 familles réexaminées, 19 bénéficient d’au moins un changement. Les six autres gardent leur fonctionnement. Le choix de conserver une étape préserve notamment le contrôle des destinataires, de l’inscription aux quiz et de la publication. Les permissions, les calculs, les données renvoyées aux étudiants et les contrats de service restent inchangés.

Le nouveau relevé du code retrouve 30 pages, 4 frontières d’erreur, 1 document de secours, 104 sous-vues, 255 composants de bibliothèque et 72 icônes. Les changements portent sur 14 composants, 5 fichiers de page, 4 modules TypeScript et 12 fichiers de tests. Les 10 nouvelles déclarations portent le total de 711 à 721, réparties sur 706 emplacements. Ce sont des comptes de code source. L’annexe conserve les positions et gestes de la première passe, sans extrapoler une couverture des 721 déclarations.

<!-- prettier-ignore -->
| Réf. | Réalisation | Vérification et résultat |
|---|---|---|
| U31 | Raccourci de retour au bilan après sa première consultation, sur les questions qui précèdent la dernière. | Quiz de trois questions, depuis la première relue, 3 activations deviennent 1. Les réponses et le bouton de confirmation restent distincts. Relecture, accusés de réception, expiration et temps rendu testés. |
| U32 | La grille et la liste par évaluation conservent le contexte de travail pendant la correction. La recherche d’un étudiant reste en mémoire, hors adresse et stockage de session. | « Moreau » est retrouvé dans les deux vues au retour. Après passage à Léa Bernard hors du filtre, sa fiche reste prioritaire. Sur 52 inscrits, la recherche en garde 49. Après « Afficher la suite », ouvrir la dernière fiche et revenir conserve les 49 lignes au lieu de 40. Recharger efface le filtre. Les contrôles d’export restent disponibles. |
| U33 | Un même filtre local accepte les mots dans un ordre différent, les accents, les espaces et les deux formes d’apostrophe. Les limites de la recherche distante restent distinctes. | « lea » passe de 0 à 1 occurrence sur 12 en classe et en notation. « demo » retrouve le cours publié. « Aline Projet » retrouve 1 proposition. Les filtres de classe et de support se combinent avec le texte. |
| U34 | Le répertoire public et l’atelier restaurent la recherche dans l’historique de navigation. | Ouvrir un élément, puis utiliser Précédent dans le navigateur. Les requêtes « web » ou « demo web » et « quiz » sont de nouveau présentes. Le lien partagé est inchangé. |
| U35 | Une commande commune retire les filtres même s’il reste des résultats. L’état vide conserve une seule commande de reprise. | Mes cours, quiz et propositions. Les filtres combinés se retirent en 1 activation, contre au moins 2 auparavant. Le focus revient à la recherche. |
| U36 | Les cartes de distribution filtrent les personnes encore en attente par nom et repère. Le filtre ignore les codes et s’efface à la fermeture. | Ouvrir les cartes, réduire les 12 lignes à une personne, essayer un nom absent et rouvrir. La distribution manuelle et le champ d’admission public restent disponibles. Aucun code dans les captures livrées. |
| U37 | Les noms sélectionnés restent lisibles au-dessus de la liste de soutenance filtrée. | Alix reste identifiable en recherchant Noé. Le scénario de notation en binôme conserve le brouillon invalide et le zéro, puis permet de reprendre une seule fiche. |
| U38 | Un accès Notation complète le titre du cours, qui ouvre toujours le planning. La grille vide conduit aux cours ou à l’effectif de la classe concernée. | Depuis une classe avec cours, accès à la bonne grille en 1 action. Même résultat à 320 px en activant le lien au clavier. Les deux états vides conduisent à la bonne classe et à la bonne section. |
| U39 | Le retour au mois courant est disponible en dehors de ce mois. Si la prochaine séance y conduit déjà, un seul bouton suffit. | Depuis mars 2029, retour en 1 activation. Contrôle du mois de Paris, du passage d’année, du focus et du lien vers la séance quand elle existe. |
| U40 | Rechercher par cours, classe et année dans Liens étudiants dès que plusieurs choix existent. | 60 cours fictifs, puis 1 résultat, 0, enfin 60 après réinitialisation au clavier. Un seul cours ne crée aucun champ. Ouverture et copie des deux adresses testées séparément. |
| U41 | Cinq destinations de section s’ajoutent uniquement quand une recherche est active. Les libellés reprennent les mots des pages. | Sur les 9 saisies, 2 donnaient une action attendue avant intervention et 9 après. La palette vide garde ses 10 raccourcis. Les cinq destinations ciblent le bon titre. |
| U42 | L’annonce tient compte des actions rapides quand aucune fiche ne correspond. | « profil » et « bibliothèque » affichent chacun une action sans message d’échec. La recherche sans action conserve l’aide de reprise. |
| U43 | L’indication partagée s’adapte à la plateforme. | Ctrl K visible avec la plateforme Win32 simulée. La combinaison ouvre la palette. Le raccourci vers le calendrier respecte le choix de continuer à modifier un profil en cours de saisie. Le raccourci Mac conserve ⌘ K. |
| U44 | La fermeture de la recherche laisse le focus au titre choisi sur la même page et le rend au déclencheur à l’annulation. | 5 titres sur 5 ciblés, y compris les passages successifs entre calendrier, activité, applications et assistant. Le retour navigateur, Échap et la protection des brouillons ont été exercés. |

Les 10 déclarations ajoutées ont une interaction reproduite dans Chrome. Elles concernent le retour au bilan (QuizStudent, ligne 775), les remises à zéro dans Mes cours (ModuleLibrary, 117), les propositions (ProposalReview, 275) et les quiz (page quiz, 133), la distribution (QuizAdmissionCards, 104), les liens étudiants (page vue-etudiante, 45 et 100), la classe (ClassesWorkspace, 239), la grille vide (GradeGrid, 550) et le mois (LessonCalendar, 157). La fonction de recherche locale est partagée entre 15 fichiers. La requête serveur et sa projection n’ont pas changé.

**Relevés complémentaires.** Les vérifications spécifiques de cette passe couvrent le répertoire publié, Mes cours, la classe filtrée, les propositions, la grille, la file, la bibliothèque, les codes, le calendrier, le groupe oral, les cours associés, le partage avec un et plusieurs cours, les corrections par évaluation et la recherche rapide aux 16 largeurs du protocole. La relecture du quiz a été contrôlée à 320, 375, 390, 768, 1024, 1280, 1440 et 1920 px. Sur 248 couples état-largeur, aucun dépassement horizontal du document supérieur à 1 px. Un défilement interne reste possible dans les blocs de code.

Sur 32 mesures axe à 320 et 1440 px, 16 signalent des différences de nom visible et accessible (`label-content-name-mismatch`). Les libellés de carte, le bouton de compte et les raccourcis sont décrits dans la première passe. Aucun autre type d’alerte sur ces 32 mesures. La plateforme Win32 a été simulée dans Chrome sur Mac. Les vérifications ne couvrent ni la dictée sur appareil, ni une session réelle au lecteur d’écran, ni un clavier virtuel réel. Aucune certification WCAG.

**Commandes du projet.** Sélections après correction, avec les numéros de ligne des fichiers à l’exécution. Le lanceur du projet utilise uniquement les données fictives. Les options de format de journal et de dossier de sortie sont omises.

```sh
pnpm test:unit --run --maxWorkers=1 src/lib/teaching/module-library.test.ts src/lib/components/publication/course-presentation.test.ts
pnpm test:unit --run --maxWorkers=1
pnpm test:worker
pnpm test:browser quiz-student.spec.ts:1064 quiz-student.spec.ts:1141 quiz-student.spec.ts:485 --workers=1
pnpm test:browser quiz-library.spec.ts:12 quiz-library.spec.ts:263 studio-reading.spec.ts:3 course-class-filter.spec.ts studio-assessment.spec.ts --project=desktop
pnpm test:browser studio-teaching.spec.ts precision-calendar.spec.ts grading-responsive.spec.ts:38 oral-defense.spec.ts:115 grading-desk.spec.ts:19 course-workspace-search.spec.ts:105 course-workspace-search.spec.ts:231 --project=desktop --workers=1
pnpm test:browser course-workspace-search.spec.ts:9 course-workspace-search.spec.ts:193 public-course-presentation.spec.ts:1009 account-navigation.spec.ts:34 grading-desk.spec.ts:19 --project=mobile --workers=1
pnpm test:browser account-navigation.spec.ts course-workspace-search.spec.ts:9 course-workspace-search.spec.ts:197 public-course-presentation.spec.ts:1009 student-navigation.spec.ts:76 --project=desktop --workers=1
pnpm test:browser pdf.spec.ts grading-selection.spec.ts --workers=1
pnpm check
pnpm check:browser
pnpm lint
pnpm build
```

- Les 17 tests unitaires ciblés sont inclus dans les 2 018 tests réussis, répartis sur 148 fichiers.
- Avant modification, les cinq scénarios de `pnpm test:browser course-class-filter.spec.ts course-workspace-search.spec.ts --project=desktop` passent. La série limitée au projet mobile ne retient que les cas marqués pour ce format. Les relevés sur mesure avec axe et les essais sur des listes fictives ne sont pas ajoutés au décompte du projet.
- **31 scénarios du projet réussis sur 31 à leur dernière exécution** (25 sur ordinateur, 6 en mobile émulé). Les deux exports testés contiennent bien les 12 étudiants malgré le filtre sur une seule personne. Une réponse tardive ne rouvre ni la classe précédente ni un ancien export. Les saisies du barème et des corrections restent protégées en quittant la page.
- Les délais de démarrage du serveur de test et d’initialisation de l’interface ont interrompu une partie des essais. Chaque scénario est compté une seule fois par projet et par titre, y compris après une reprise. Le premier essai de retour navigateur dans le répertoire a été repris en attendant l’ouverture effective du cours avant de revenir.
- Prettier et ESLint réussis. Vérification des types Svelte sans erreur ni avertissement, types des tests navigateur valides. Build Cloudflare terminé. Les avertissements de Vite sur `node:dns/promises` et les blocs de plus de 500 ko après minification étaient déjà présents. Le contrôle Svelte et le build ont utilisé une copie locale du projet sans secrets. La suite Worker a réussi ses 27 tests. Les 252 scénarios navigateur de la première passe n’ont pas tous été rejoués dans cette seconde passe.
- Aucun changement des API, de la base ni des autorisations. Aucun envoi réel, aucune clôture réelle, aucune publication. Sur les 36 fichiers de cette passe, 21 avaient déjà des modifications locales. Le correctif sépare les contributions et aucun commit ne les regroupe. Aucune nouvelle décision métier nécessaire pour ces raccourcis.

### Fichiers de la deuxième passe

Le registre `AUDIT-UX-UI.md` complète les 35 fichiers ci-dessous. Le décompte compare les fichiers à leur état au début de cette passe, y compris les travaux déjà présents dans le dossier. Le correctif séparé contient uniquement les écarts de cette passe et a été vérifié à blanc sur la copie de départ.

<!-- prettier-ignore -->
| Fichier | Lignes ajoutées | Lignes retirées |
|---|---:|---:|
| `src/lib/components/grading/CorrectionIndex.svelte` | 3 | 2 |
| `src/lib/components/grading/CorrectionQueue.svelte` | 7 | 10 |
| `src/lib/components/grading/GradeGrid.svelte` | 52 | 14 |
| `src/lib/components/grading/OralRoster.svelte` | 8 | 3 |
| `src/lib/components/grading/ProposalReview.svelte` | 8 | 4 |
| `src/lib/components/publication/course-presentation.test.ts` | 3 | 0 |
| `src/lib/components/publication/course-presentation.ts` | 5 | 7 |
| `src/lib/components/quizzes/QuizAdmissionCards.svelte` | 29 | 10 |
| `src/lib/components/quizzes/QuizStudent.svelte` | 9 | 1 |
| `src/lib/components/quizzes/QuizTeacherRoom.svelte` | 3 | 2 |
| `src/lib/components/shared/SearchTrigger.svelte` | 6 | 1 |
| `src/lib/components/teacher/LessonCalendar.svelte` | 14 | 7 |
| `src/lib/components/teacher/ModuleLibrary.svelte` | 10 | 3 |
| `src/lib/components/teacher/WorkspaceCommands.svelte` | 58 | 12 |
| `src/lib/components/teaching/ClassRoster.svelte` | 3 | 5 |
| `src/lib/components/teaching/ClassesWorkspace.svelte` | 13 | 2 |
| `src/lib/components/teaching/workspace-navigation.svelte.ts` | 11 | 1 |
| `src/lib/teaching/module-library.test.ts` | 2 | 0 |
| `src/lib/teaching/module-library.ts` | 6 | 5 |
| `src/lib/teaching/workspace-search.ts` | 10 | 0 |
| `src/routes/classes/[classId]/+page.svelte` | 8 | 3 |
| `src/routes/enseignant/applications/+page.svelte` | 3 | 3 |
| `src/routes/enseignant/modules/[moduleId]/atelier/+page.svelte` | 8 | 5 |
| `src/routes/enseignant/quiz/+page.svelte` | 17 | 9 |
| `src/routes/enseignant/vue-etudiante/+page.svelte` | 36 | 2 |
| `tests/browser/account-navigation.spec.ts` | 11 | 0 |
| `tests/browser/course-class-filter.spec.ts` | 4 | 0 |
| `tests/browser/course-workspace-search.spec.ts` | 11 | 0 |
| `tests/browser/grading-responsive.spec.ts` | 1 | 0 |
| `tests/browser/precision-calendar.spec.ts` | 4 | 0 |
| `tests/browser/quiz-library.spec.ts` | 10 | 0 |
| `tests/browser/quiz-student.spec.ts` | 5 | 0 |
| `tests/browser/studio-assessment.spec.ts` | 1 | 1 |
| `tests/browser/studio-reading.spec.ts` | 5 | 0 |
| `tests/browser/studio-teaching.spec.ts` | 6 | 0 |

## Troisième passe · 28 décembre 2026

### Périmètre et méthode

Je reprends l’état local des deux passes précédentes avec leurs 44 corrections. Objectif pour les deux rôles sur Campus local, conserver l’action choisie, les informations saisies et la destination, y compris au clavier. Une copie refusée doit toujours permettre la sélection manuelle. Toutes les écritures de validation sont réservées aux données fictives du banc d’essai, sans envoi externe.

| Objet      | État au départ        | Contrôle                                                                                                                        |
| ---------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Routes     | Audité                | 30 pages SvelteKit, 2 layouts, 4 erreurs locales et le secours global. Comparer les sources à la carte Floorplan.               |
| Composants | Exploration partielle | 255 fichiers Svelte de bibliothèque. Distinguer une déclaration, un élément rendu et une interaction physique.                  |
| Sous-vues  | Exploration partielle | 104 emplacements dans l’inventaire source. Recouper avec les états ouverts et les scénarios conditionnels.                      |
| Contrôles  | Exploration partielle | 721 déclarations, 706 positions distinctes. Les composants imbriqués ne correspondent pas nécessairement à des boutons séparés. |
| Parcours   | Exploration partielle | Rejouer les deux rôles, les erreurs, les écrans restreints et les commandes transversales.                                      |

### État observé avant intervention

Le relevé initial a couvert 87 états sur les deux rôles et les entrées publiques, avant tout changement d’interface de cette passe. Chaque état a été redimensionné à 320, 375, 390, 639, 640, 641, 767, 768, 769, 810, 1 023, 1 024, 1 025, 1 280, 1 440 et 1 920 px. Sur 1 392 observations, aucun débordement horizontal du document. Les listes, tableaux et menus peuvent défiler à l’intérieur de leur conteneur. Le relevé par Tab et survol a enregistré 1 413 passages de focus et 1 701 survols confirmés, répétitions entre états comprises. Un focus observé n’établit pas à lui seul sa visibilité.

Les 174 passages axe en clair à 1 440 et sombre à 320 ont relevé un écart de texte et nom accessible dans 73 rendus, une alerte de taille de cible dans le barème et une de région dans le sélecteur de thème. Les métadonnées des classes et la date du cours sont fournies séparément par description. Le raccourci de recherche et les initiales de l’avatar sont des repères secondaires. Conserver le nom de la personne, la portée de la recherche et les raccourcis. Contrôler à part l’index de quiz et la description des cartes. Les codes privés ne figurent pas dans les preuves livrées.

| ID, priorité, emplacement                                                                         | Manipulation et preuve avant                                                                                                                                               | Cause et conséquence                                                                                           | Correction recommandée et critère de réussite                                                                                                                       | Statut |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| U45 · P1 · Navigation enseignante, SidebarState                                                   | À 375 px, Ctrl K puis Ctrl B ouvre deux dialogues. Le second prend le focus. À 1 440 px deux keydown consécutifs d’un même appui redéplient la barre.                      | Le raccourci global ignore les couches et la répétition. On perd la recherche ou sa position.                  | Ignorer les répétitions et les autres modales. Un seul dialogue doit garder le focus, le raccourci doit encore ouvrir et fermer la navigation seule.                | Audité |
| U46 · P1 · Quiz, QuizAdmissionCards                                                               | Réussir une copie puis refuser la suivante sur la même ligne. Une confirmation et une alerte coexistent. Un double clic déclenche deux écritures simulées.                 | Succès et erreur indépendants, erreur sous la liste. Risque de remettre un ancien lien individuel.             | N’autoriser qu’une écriture en cours, remplacer le succès par l’erreur sur la bonne ligne, laisser le code disponible et tester une nouvelle tentative.             | Audité |
| U47 · P2 · Liens étudiants, atelier et lecteur public, CopyLink                                   | Double clic sur la classe, puis copie du cours. Trois écritures et deux « Lien copié. » après 2,5 s.                                                                       | Chaque instance garde sa confirmation, sans délai ni protection du double clic. On ne sait plus quoi partager. | Confirmation transitoire, effacée au changement de contrôle. Une écriture par action et champ manuel sélectionné en cas de refus.                                   | Audité |
| U48 · P2 · Mes classes, ClassesWorkspace                                                          | Avec deux classes, ⌘-clic sur la seconde. Aucun nouvel onglet et la première URL change.                                                                                   | Le gestionnaire intercepte chaque clic et empêche la comparaison.                                              | Réserver la sélection locale au clic simple et à Entrée. Vérifier la deuxième URL dans le nouvel onglet et le maintien de la première.                              | Audité |
| U49 · P2 · Documents du cours, ReferenceDocumentsEditor                                           | Ajouter un document puis une section à 320 px. Le focus reste sur chaque bouton sous le champ ajouté. Le titre vide obligatoire bloque l’enregistrement sans retour local. | L’ajout place le nouvel élément avant le bouton. Revenir au champ demande de remonter.                         | Cibler le titre ou le corps créé. Permettre de renoncer uniquement au formulaire vierge nouvellement ouvert. Préserver tout texte, document existant et validation. | Audité |
| U50 · P2 · Quiz en direct, suivi individuel                                                       | Choisir le statut prêt et chercher un nom absent. Le tableau est vide et le filtre reste actif après effacement du texte.                                                  | Deux contrôles à retrouver et à modifier séparément.                                                           | Offrir la remise à zéro dans le résultat vide, restaurer le focus de recherche et retrouver tous les participants en une action sans changer la salle.              | Audité |
| U51 · P2 · Atelier, index de correction et de proposition, file de corrections, soutenance, codes | Chercher xyzaucun dans chaque liste. L’état vide n’a pas d’action de reprise, et la croix native dépend du navigateur.                                                     | Pour relancer la recherche il faut retrouver le champ, tout sélectionner puis effacer.                         | Depuis le résultat vide, effacer la seule recherche et replacer le focus dans le champ. Conserver le groupe de soutenance, l’évaluation ou la fiche active.         | Audité |
| U52 · P3 · Recherche dans le cours et dans Campus                                                 | À 320 px le dernier exemple est coupé après « ress » dans le cours et après « action » dans Campus.                                                                        | Exemples trop longs pour le champ avec loupe, indication inachevée.                                            | Choisir des exemples courts dans le champ, conserver l’intitulé et la description accessibles. Vérifier les deux fenêtres à 320 px.                                 | Audité |
| U53 · P3 · Création complète et documents du cours                                                | Le titre de la page et la rubrique Informations indiquent tous deux que le nom suffit. Dans Documents deux phrases successives rappellent la confidentialité.              | Aides répétées de sections autonomes, lecture et défilement superflus.                                         | Un seul rappel par contexte, conserver le rappel du formulaire court, l’état de sauvegarde et l’avertissement de confidentialité.                                   | Audité |
| U54 · P2 · QuizDraftEditor, index                                                                 | Lire les trois boutons à 1 440 px. Le nom ajoute un séparateur entre le numéro et l’énoncé. Axe signale les trois cibles.                                                  | Le texte visible complet ne se retrouve pas tel quel dans le nom pour la commande vocale.                      | Construire le nom à partir du texte affiché en conservant le mot « Question », le numéro et l’état sélectionné. Repasser axe et le clavier.                         | Audité |

Le choix de supprimer un document ou une section **déjà enregistrés** reste une décision produit. Les ancres et les références d’une publication peuvent en dépendre. Cette passe se limite à l’ajout et au retour sur un formulaire encore vierge.

### Écarts trouvés en rejouant les tests

| ID, priorité, emplacement                    | Manipulation et preuve avant                                                                                                                                                               | Cause et conséquence                                                                                 | Correction recommandée et critère de réussite                                                                                     | Statut |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------ |
| U55 · P2 · Mes cours et bibliothèque de quiz | Choisir une classe, parcourir un cours puis revenir. Le test course-class-filter attend la commande pendant 240 s. Chrome expose « Réinitialiserles filtres ». Même balisage pour le quiz. | Espace en tête de la deuxième portion perdu à la compilation. Le nom ne correspond plus à la dictée. | Placer l’espace entre les deux portions. Opérer le bouton par son nom entier, y compris quand seul « Réinitialiser » est affiché. | Audité |

Une première exécution de la navigation du compte a abouti dans Mes cours après Entrée sur une requête calendrier. À reproduire avec et sans observation des événements. Lors du premier essai intermédiaire de U49 à U51, les références de champs non réactives ont déclenché sept avertissements Svelte et empêché l’ouverture des vues de développement concernées. Après déclaration réactive, les six reprises et les deux ajouts ont fonctionné dans la même fixture.

| ID, priorité, emplacement                        | Manipulation et preuve avant                                                                                                                                                                                                                                                                  | Cause et conséquence                                                                                                                                            | Correction recommandée et critère de réussite                                                                                                                                          | Statut |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| U56 · P1 · Recherche partagée, retour navigateur | Depuis Compte, revenir aux Applications puis déclencher immédiatement Ctrl K, saisir « calendrier école » et valider. Sur cinq répétitions avec journal des événements, deux ouvertures de Mes cours et une perte du focus attendu. Échec aussi dans account-navigation sans instrumentation. | La fin du retour ferme la fenêtre qui vient de s’ouvrir. Le champ passe de la requête à une valeur vide et la première action redevient Mes cours avant Entrée. | Attendre la fin du changement de page déjà engagé avant d’ouvrir la recherche. Vérifier les deux titres successifs avec retour rapide, navigation normale, Échap et saisie sans délai. | Audité |

| ID, priorité, emplacement                           | Manipulation et preuve avant                                                                                                                                                    | Cause et conséquence                                                                                                                     | Correction recommandée et critère de réussite                                                                                                      | Statut |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| U57 · P2 · Documents du cours, deux actions d’ajout | Recharger un document enregistré et cliquer immédiatement sur « Ajouter une section ». Chrome expose un bouton actif mais aucune deuxième zone de saisie n’apparaît après 15 s. | La page est rendue avant le branchement des événements côté client. Le premier clic peut être perdu, y compris pour un nouveau document. | Attendre le montage des contrôles avant de les activer. Une seule activation doit créer et cibler la nouvelle zone, même juste après rechargement. | Audité |

## Direction artistique · 28 décembre 2026

### Point de départ et portée

Les captures de référence commencent après les corrections de la troisième passe. Les tableaux précédents décrivent les constats et statuts de leur époque. Le découpage ci-dessous concerne uniquement la refonte. Les 30 pages SvelteKit gardent leurs adresses. L’enseignant retrouve le cours et la classe en cours de travail. Côté étudiant, la lecture, les dates de remise et l’accès au quiz passent avant les outils de gestion.

La galerie locale Campus-Studio.html compare 88 vues et états sur un même jeu de données fictives. Elle contient 528 images, avec deux versions en 1 440 px et 390 px clairs et en 320 px sombre. Le cas du calcul pondéré a été ajouté après avoir ouvert les trois sélecteurs imbriqués. Sa référence montre l’état juste avant cette correction. Les images agrandies permettent d’inspecter les textes et les commandes. Les vues représentent des exemples de contenu, y compris les états sans résultat ou avec une erreur.

### Compositions retenues

| Surface                                       | Changement et raison                                                                                                                                                                                                                                                                             | Adaptation ou contrôle                                                                                                                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navigation et recherche                       | La colonne vert encre situe l’espace enseignant. Le repère clair indique la destination. Le nom, les initiales et la commande du compte restent ensemble. La recherche prend la forme d’un champ d’accès rapide.                                                                                 | La navigation devient temporaire en largeur réduite. La fermeture est à côté de la saisie. Vérification du clavier, du zoom et du retour de l’historique.                                               |
| Accueil et bibliothèques                      | La prochaine séance et le mois forment un ensemble. Les cours et quiz passent de cartes de hauteurs différentes à des lignes dont les commandes s’alignent. L’illustration de l’état vide indique le type d’objet.                                                                               | Le calendrier se déplie sur téléphone. Les filtres et actions se répartissent sur plusieurs lignes. Le nom de la classe et le titre de la séance gardent chacun leur élément.                           |
| Compte, accès et années                       | L’illustration du livre partage l’écran avec la connexion. Les réglages précèdent les reçus d’activité. Des liens rapprochent autorisations, connexion d’un assistant, calendrier et activité.                                                                                                   | L’image devient compacte. Les actions de compte restent proches du nom. L’année et les décisions de clôture restent identifiables.                                                                      |
| Classes, liens et préparation                 | La sélection, la liste et les cours associés tiennent côte à côte sur grand écran. Les six destinations du cours se lisent sur une même bande. Un lien près du titre retrouve la séance choisie. Le contenu édité est séparé du sommaire.                                                        | Sur téléphone, sélecteur compact et panneaux. Création courte et éditeur complet conservés. Depuis le calendrier, le lien du planning cible le champ de la séance.                                      |
| Partage                                       | La commande d’approbation rejoint la classe. L’aperçu reste lisible et la dépublication garde sa confirmation distincte.                                                                                                                                                                         | Un lien à la fin de l’aperçu revient à l’unique groupe d’actions. Vérification du contexte sélectionné et de l’historique.                                                                              |
| Lecture publique, répertoire et textes légaux | Les grandes entrées utilisent les caractères à empattements du système. La marge accueille les repères et le texte garde sa colonne. Grilles et échéances indépendantes précèdent les longues consignes. L’ordre interne des dossiers structurés est conservé.                                   | Retour et copie sur une ligne quand la largeur le permet. Recherche, navigation entre supports, liens profonds et anciens contenus testés.                                                              |
| Barèmes et résultats                          | Le sommaire reste à proximité de la grille. La consigne de répartition des 100 % précède les champs. Les sections du calcul pondéré affichent leur titre et leur maximum sur deux lignes. Une case de 24 px garde sa zone de clic étendue.                                                       | À 320 px, ouvrir la troisième composante masquait le maximum. Le poids et la suppression passent sous les choix ouverts. Le test vérifie la visibilité, la largeur du libellé et la valeur 60 du champ. |
| Notation, propositions et soutenance          | Le contexte de classe et la finalisation rejoignent la marge du registre. La correction regroupe identité, évaluation et raccourcis. Le panneau de finalisation renvoie aux blocages de la classe. Les filtres restent près des propositions. Le passage et le temps sont associés visuellement. | Sur petit écran, contexte repliable et accès direct au bilan. Vérification des brouillons, des zéros, du changement d’étudiant et du retour à la grille.                                                |
| Quiz                                          | Le brouillon sépare index et question. La salle distingue admission et progression. Avant le départ, les temps indisponibles et la progression nulle ne sont plus répétés. Le code individuel est le point d’entrée étudiant.                                                                    | Le suivi détaille les données du quiz démarré. Présences, confirmations, participation et récupération des réponses testées avec les services de test.                                                  |
| Dialogues et erreurs                          | Les dialogues sur téléphone partent du bas de l’écran avec une marge de sécurité. La recherche reste haute. Les erreurs donnent le motif et les moyens de reprendre sans doublon décoratif.                                                                                                      | Les feuilles et les fenêtres utilisent les commandes natives du projet. Les titres, les pieds d’action et le bouton de fermeture ont une position stable.                                               |

Les titres du bureau utilisent Instrument Sans, les commandes Inter. Les pictogrammes courants font 18 px et ceux de la navigation 1,2 rem. Les quatre accents restent disponibles. Les rôles des couleurs, les exemples d’emploi et les dimensions sont dans DESIGN.md. Aucune nouvelle police à télécharger.

### Mesures comparées

Positions verticales en pixels CSS depuis le haut du document, arrondies sur la même vue avant et après. Les gains sont propres aux contenus et aux dimensions indiqués.

| Repère                               | Largeur | Avant | Après | Gain en hauteur |
| ------------------------------------ | ------: | ----: | ----: | --------------: |
| Tableau des étudiants de la grille   |   1 440 |   670 |   387 |             283 |
| Tableau des étudiants de la classe   |   1 440 |   679 |   507 |             172 |
| Tableau des participants du quiz     |   1 440 |   399 |   329 |              70 |
| Premier titre de cours du catalogue  |     390 |   532 |   431 |             101 |
| Titre des supports du cours étudiant |     390 |   622 |   532 |              90 |

### Vérification et limites

- La campagne Playwright a relevé 1 584 mises en page sur 88 vues et états, à 320, 375, 390, 430, 639, 640, 641, 767, 768, 769, 810, 900, 1 023, 1 024, 1 025, 1 280, 1 440 et 1 920 px. Les 704 captures finales couvrent huit largeurs. Aucun débordement horizontal du document supérieur à 1 px. Les quatre alertes de limite du conteneur de notifications concernaient le support de la notification de quiz. Le texte restait visible. Les tiroirs du calcul pondéré ont fait l’objet d’une vérification distincte du texte, car le document pouvait tenir même avec un libellé coupé.
- Les 84 combinaisons Playwright ciblées ont réussi au dernier passage de chacune. Elles correspondent à 67 scénarios distincts de 35 fichiers, dont 17 rejoués dans le projet mobile. Les reprises ont vérifié le rapprochement du champ de recherche et de la fermeture, la stabilisation de l’enregistrement du brouillon, le nom de classe distinct de la séance et le dépliage des choix du calcul. Les mesures de largeur ont attendu que le libellé soit visible. Le relevé agrège les exécutions de la phase. Les 88 vues ne représentent ni 88 routes ni une activation de toutes les commandes conditionnelles.
- Les commandes de référence sont `pnpm test:browser` sur les scénarios ciblés, `pnpm test:unit --run --maxWorkers=1` avec 2 018 tests réussis, `pnpm test:worker` avec 27 réussites, `pnpm lint --concurrency 2`, `pnpm check:browser`, `pnpm check` et `pnpm build`. Les deux dernières commandes ont utilisé une copie isolée sans configuration privée. Le contrôle Svelte est sans erreur ni avertissement. La compilation Cloudflare signale les gros fichiers JavaScript et l’externalisation de `node:dns/promises` côté navigateur. Le vérificateur de composants Svelte a examiné les 49 fichiers Svelte modifiés.
- La revue Impeccable de GPT-6.2-Sol s’appuie sur Chrome sur le Mac et sur les captures de test pour les autres vues. Le catalogue et l’éditeur affichaient une erreur en local. Les lectures serveur aboutissaient, puis des dépendances précompilées de Vite renvoyaient HTTP 504. Après rechargement du serveur, les trois imports testés fonctionnent dans Chrome vierge. Sur le compte local, Mes cours, la préparation et le planning s’ouvrent. L’agent a confirmé les huit entrées et les destinations des deux commandes de préparation. Le champ de la séance sélectionnée reçoit le focus. Les onglets enseignant et étudiant ont été conservés. Aucun changement de données ou de configuration d’accès.
- Les 176 analyses axe sur ordinateur et petit écran ont produit trois familles d’alertes dans 76 analyses. 74 analyses signalent un écart de nom visible sur des commandes avec raccourci, des initiales et des liens enrichis. Deux analyses signalent les groupes du menu de thème rendu hors des repères principaux. Une analyse à 320 px signale une case partiellement sous l’en-tête fixe après redimensionnement à mi-défilement. En accédant au clavier à chacune des neuf cases ouvertes, ses bords supérieur et inférieur et son centre étaient exposés et cliquables au focus. Les catégories se recouvrent. Les noms utiles, les raccourcis et les groupes nommés du menu sont conservés. La commande vocale et les lecteurs d’écran sur matériel réel restent à contrôler. Les contrastes n’ont pas pu être déterminés automatiquement pour certains éléments dans 40 analyses. Aucune certification WCAG.
- Rapports de contraste mesurés sur les couleurs opaques du thème. Le texte principal sur le fond atteint 13,71 pour 1 en clair et 14,63 pour 1 en sombre. Le texte secondaire atteint respectivement 5,82 et 9,75 pour 1. La navigation claire sur le vert encre atteint 12,70 pour 1. Ces mesures n’incluent pas toutes les superpositions ni les images.
- La carte locale Floorplan associe les 30 pages aux fichiers SvelteKit. Ses 16 parcours comprennent la reprise d’une séance et le passage de la finalisation aux copies à corriger. Les changements de la refonte sont séparés de l’audit dans les travaux récents. Le signal de taille des fichiers reste à surveiller.

### Retour par lot

Les six lots sont relatifs à la copie de départ de cette phase. Navigation commune, lecture publique, préparation, évaluation, documentation et sources Floorplan ont chacun un correctif séparé. Les fichiers générés de la carte se reconstruisent à partir des sources locales. Le contrôle applique chaque lot en sens inverse puis dans le sens normal sur une copie de travail et compare les fichiers octet par octet. Aucun déploiement, aucune branche réécrite.

## Annexe de traçabilité

Le point de départ est la ligne du fichier Svelte dans l’état initial. Une déclaration dans une boucle compte une fois. Les déclencheurs composés peuvent partager une cible native. Les champs masqués et les primitives internes de la bibliothèque sont exclus du nombre de déclarations.

Les repères correspondent aux lignes initiales. Le code I indique un chemin Svelte relevé au départ, V une nouvelle observation après changement, F le focus, S le survol confirmé, C le clic, T la saisie, M le changement, K la frappe, P le toucher et D le basculement natif. Un point médian indique une ligne sans correspondance instrumentée. Ces marqueurs sont des observations minimales. Un emplacement de composant peut être un ancêtre du contrôle. Un fichier sans élément natif propre ou une couche rendue par portail peut être absent de la trace même si un test métier la traverse. Aucune activation n’est déduite d’une simple présence.

<!-- prettier-ignore -->
| Fichier sous src | Rendu | Contrôles et lignes | Sous-vues et lignes |
|---|---|---|---|
| `…/ActionNotice.svelte` | · | — | — |
| `…/ActionToaster.svelte` | IV modifié | — | — |
| `…/annual/AnnualConfirmation.svelte` | V | Input 176 VFTM, Checkbox 203 VFSC, Input 225 VFTM, Button 258 VFSC, Button 273 V, Button 274 VFSC | AlertDialog 120 · |
| `…/annual/AnnualDecision.svelte` | IV | Button 30 IVFSK, Button 42 IVFSCK, Button 52 IVFSCK | — |
| `…/annual/AnnualHistory.svelte` | V | Button 44 ·, summary 135 VFCK, Button 167 V | details 134 · |
| `…/annual/AnnualModuleChoice.svelte` | V | NativeSelect 29 VTM | — |
| `…/annual/AnnualSummary.svelte` | IV | — | — |
| `…/annual/AnnualWorkspace.svelte` | IV | NativeSelect 507 IVFSTMK, Button 576 V, Button 580 V, Button 626 ·, Form.Button 658 VFCK, Form.Button 673 IVFSCK, Button 711 IVFSK, Button 720 IVFSC, Button 735 IVFSCK, Form.Button 787 VFSC, Button 796 IVFSCK, Button 874 · | Sheet 828 · |
| `…/auth/AgentConnectionCommands.svelte` | IV | Textarea 87 IVFSK, Button 95 IVFSK, summary 124 IVFSCK | details 123 · |
| `…/auth/ApplicationAccess.svelte` | IV modifié | a 10 IVFK | — |
| `…/auth/ApplicationConsent.svelte` | V | input 177 VFSCTMK, summary 192 VFSCK, input 219 VFSCTM, input 252 VFSCTM, input 268 V, a 297 V, Button 312 VFSC, Button 314 VFSC | details 191 · |
| `…/auth/ApplicationGrant.svelte` | V | summary 155 VFSC, Button 186 VFK, Button 195 VFSC, Form.Button 203 VFSC | details 154 · |
| `…/auth/TeacherAccess.svelte` | IV | Button 204 IVFSCK, Button 307 ·, a 322 IVFSK, summary 335 IVFSCK, Button 348 IVFSK | details 334 · |
| `…/calendar/CalendarConnection.svelte` | IV | Button 165 V, Button 179 IVFSCK, Button 230 VFSC, Button 244 VF, Button 251 VFSC, Input 269 IVFSTMK, summary 305 VFCK, a 310 V | details 304 · |
| `…/calendar/CalendarMappings.svelte` | IV | Button 82 IVFSC, NativeSelect 130 IVFTM, NativeSelect 161 VFTM | — |
| `…/calendar/DailyCalendarSync.svelte` | · | a 38 · | — |
| `…/errors/ErrorContent.svelte` | IV | Button 63 VFSCK, Button 66 VFCK, Button 70 IVFSK | — |
| `…/grading/AnnualGradePolicy.svelte` | IV | Sheet.Trigger 106 IVFSCK, Button 108 IVFSCK, Input 141 IVFSTMK, Input 154 IVFSK, NativeSelect 168 IVFSK, Input 179 IVFSK, Button 189 IVFSCK, Button 196 · | Sheet 105 IVFSCK |
| `…/grading/CorrectionCalculationDetails.svelte` | IV | — | — |
| `…/grading/CorrectionCriteria.svelte` | IV | Tabs.Trigger 66 I | Tabs 52 IVFSTMK |
| `…/grading/CorrectionField.svelte` | IV | NativeSelect 60 IVFSTMK, Textarea 78 IVFSTMK, Input 91 IVFSTMK | — |
| `…/grading/CorrectionIndex.svelte` | IV modifié | NativeSelect 51 IVFSK, Input 68 IVFSTMK, Button 73 IVFSK | — |
| `…/grading/CorrectionQueue.svelte` | IV | NativeSelect 76 IVFSK, Input 88 IVFSK, Button 110 IVFSK, Button 119 · | — |
| `…/grading/CriterionScore.svelte` | IV | Input 56 IVFSTMK | — |
| `…/grading/DetailedCorrection.svelte` | IV | Button 53 V, summary 94 VFCK, summary 98 VFCK, summary 125 VFCK, Button 127 V, Button 148 · | details 93 ·, details 97 ·, details 124 VFCK |
| `…/grading/DetailedCorrectionDraft.svelte` | IV | Button 532 IVFSCK, Button 535 IVFSK, NativeSelect 565 IVFSTMK, Button 589 IVFSK, Button 608 IVFSCKP, Button 617 IV, Button 625 IVFSK, Button 639 IVS, Button 661 IVFSCK, Button 670 IVFSCK, Button 701 ·, Button 710 ·, Button 809 I, Button 815 I, Button 894 IVFSCK, Button 907 IVFSCKP, Button 933 IVFSK, Button 942 IVFCK, AlertDialog.Cancel 967 V, AlertDialog.Action 967 V | AlertDialog 954 · |
| `…/grading/GradeDecision.svelte` | IV | Sheet.Trigger 73 IVFSCK, Button 75 IVFSCK, Button 118 VFSC, Button 119 V, Button 127 IVFSC | Sheet 72 IVFSCK |
| `…/grading/GradeExport.svelte` | IV | Button 131 IVFSC, Button 146 IVFSK, Button 173 ·, summary 195 ·, Sheet.Trigger 207 IVFSCK, Button 209 IVFSCK, Button 243 IVFSK, Button 253 IVFSK | details 194 ·, Sheet 206 IVFSCK |
| `…/grading/GradeGrid.svelte` | IV modifié | Input 307 IVFSTMK, NativeSelect 319 IVFSK, Button 375 IVFSCK, NativeSelect 397 IVFSK, NativeSelect 422 IVFSK, Button 464 IVFSK, Button 475 V, Button 497 ·, Button 519 ·, Button 532 ·, Button 546 V, Button 557 ·, Button 564 IVFSK, Sheet.Trigger 589 IVFSCK, Button 591 IVFSCK, Sheet.Close 620 VFSC, Button 622 VFSC, Button 638 VFCK †, Button 653 VFCK †, Button 675 IVFSK, Button 705 IVFSCK, Button 746 VFSC | Sheet 588 IVFSCK |
| `…/grading/OralPassage.svelte` | IV | Sheet.Trigger 288 IVFSCK, Button 290 IVFSCK, input 360 VFSCTM, input 370 ·, Button 384 VFSC, Button 391 VFSC, Button 416 IVFSCK, Button 423 IVFSCK, Button 426 ·, Button 428 IVFSC, AlertDialog.Cancel 449 VFSC, AlertDialog.Action 450 V | Sheet 287 IVFSCK, AlertDialog 436 · |
| `…/grading/OralPostpone.svelte` | · | Button 58 · | — |
| `…/grading/OralRoster.svelte` | IV modifié | Input 37 IVFSTMK, Checkbox 51 IVFSCK, Button 73 IVFSCK | — |
| `…/grading/OralRubricNotice.svelte` | V | Button 20 V | — |
| `…/grading/OralSchedule.svelte` | IV | Button 311 VF, Sheet.Trigger 333 IVFSCK, Button 335 IVFSCK, Button 384 ·, Button 387 ·, Button 401 VFSC, Button 422 VFSC, Button 432 VFSC, Button 437 IVFSCK, AlertDialog.Cancel 452 VFSC, AlertDialog.Action 453 V | Sheet 332 IVFSCK, AlertDialog 445 · |
| `…/grading/OralScheduleFields.svelte` | V | Input 93 VFSTMK, Button 104 V, summary 119 VFS, Checkbox 137 VFSC, Input 165 VFTM, Button 183 V, Button 190 V, Button 198 VFSC, NativeSelect 209 ·, Button 225 V, Button 240 VFSC, Button 247 VFSC, Button 257 V | details 118 · |
| `…/grading/OralScoreField.svelte` | IV | Input 57 IVFSTMK | — |
| `…/grading/OralScoring.svelte` | IV | Button 68 VFSC, Button 77 VFSC, input 133 ·, summary 158 IVFSCK, NativeSelect 179 VTM, NativeSelect 258 V, Input 276 VFTM, Button 287 VFSC | details 157 · |
| `…/grading/OralTimer.svelte` | IV | Button 57 IVFSCK, summary 61 IVFSCK, Input 67 IV | details 60 · |
| `…/grading/OralWorkspace.svelte` | IV | Button 97 IVFSCK, NativeSelect 108 IVFSK, Button 130 ·, Button 149 IVFSK | — |
| `…/grading/ProposalGradeComparison.svelte` | IV | — | — |
| `…/grading/ProposalReview.svelte` | IV modifié | Button 193 IVFSK, Button 213 ·, Button 220 ·, Button 230 ·, Input 249 IVFSTMK, ToggleGroup.Item 261 IVFSK, ToggleGroup.Item 262 IVS, ToggleGroup.Item 265 IVS, Button 283 ·, Button 284 ·, Button 287 ·, Button 300 VFCK †, Button 326 IVFSK | ToggleGroup 252 IVFSK |
| `…/grading/ProposalReviewDraft.svelte` | IV modifié | Button 430 IVFSK, Button 436 IVFSK, Button 439 IVFSK, Button 442 IVFSK, Button 494 IV, Button 505 IVFSK, Button 518 IVFSK, Button 558 VFSC, Button 597 V, Tabs.Trigger 650 IVFSCK, Button 736 IVFSCK, Button 787 V, Button 792 V, summary 807 VFCK, Button 854 IVFSCK, Button 860 IVFSK, AlertDialog.Cancel 893 ·, AlertDialog.Action 893 · | Tabs 644 IVFSCTMK, details 806 VFCK, AlertDialog 884 · |
| `…/grading/ProposalScore.svelte` | IV modifié | Input 87 IVFSTMK | — |
| `…/grading/RubricAssessmentEditor.svelte` | IV | Button 148 IVFSCK, summary 284 VFSC, Button 300 IVFSCK, Button 351 IVFSK, DropdownMenu.Trigger 374 IVFSK, DropdownMenu.Item 380 VFSC, DropdownMenu.Item 382 VFK, DropdownMenu.Item 384 VS, DropdownMenu.Item 386 VFSK | details 283 ·, DropdownMenu 373 IVFSK |
| `…/grading/RubricAssessmentPicker.svelte` | IV | Checkbox 42 IV | — |
| `…/grading/RubricCriteria.svelte` | IV | — | — |
| `…/grading/RubricEditor.svelte` | IV | Button 475 IVFSCK, Button 505 IVFSCK, Button 514 V, Button 522 VFSC, Button 569 IVFSCK, Button 613 VC, Button 619 IVFSCK, summary 631 ·, summary 637 IVFSCK, summary 644 ·, Button 688 IVS, Button 708 V, Button 722 IVS, Button 752 IV, Button 761 IVFSC, AlertDialog.Cancel 787 IVFSC, AlertDialog.Action 787 IVFSC, AlertDialog.Cancel 813 VFSC, AlertDialog.Action 813 VFSC | details 630 ·, details 636 ·, details 643 ·, AlertDialog 770 ·, AlertDialog 801 · |
| `…/grading/RubricField.svelte` | IV | NativeSelect 65 IVFSTMK, Textarea 83 IVFSTMK, Input 96 IVFSTMK, Input 112 IVFSTMK | — |
| `…/grading/RubricResults.svelte` | IV | Button 133 IV, summary 178 IVFSCK, Button 201 IV, Button 222 IV, Button 249 IV, summary 259 IVFSCK | details 177 ·, details 258 · |
| `…/grading/RubricSectionIndex.svelte` | IV | a 22 IVFSK, NativeSelect 37 IVFSK | — |
| `…/grading/RubricSimulation.svelte` | IV | Sheet.Trigger 33 IVFSC, Button 35 IVFSC, summary 59 IVFSCK, Input 75 VFT | Sheet 32 IVFSC, details 58 · |
| `…/grading/RubricSummary.svelte` | IV | Button 79 IVFCK, Button 143 VFCK, Button 145 VFCK, summary 156 VFCK, Button 162 VFCK | details 155 · |
| `…/grading/StudentGradeExport.svelte` | IV | Button 118 IVFSCK, Button 137 · | — |
| `…/grading/StudentGradeSummary.svelte` | IV | Button 49 IVFSCK | — |
| `…/legal/LegalFooter.svelte` | IV | a 11 IVFSK, a 12 IVFSK, a 13 IVFSK, a 14 IVFSK, a 15 IVFSK | — |
| `…/legal/LegalPage.svelte` | IV modifié | a 23 IVFSK, summary 42 · | details 41 · |
| `…/legal/PrivacyNotice.svelte` | IV | a 9 IVFSK | — |
| `…/publication/CourseAssignments.svelte` | IV | Button 42 VFSC, Button 54 V, Button 98 · | — |
| `…/publication/CourseCode.svelte` | V | Tabs.Trigger 35 VFSCK | Tabs 28 VFSCK |
| `…/publication/CourseDossierRubric.svelte` | V | summary 40 VFCK | details 39 · |
| `…/publication/CourseMarkdown.svelte` | IV | a 60 V, a 66 VFCK | — |
| `…/publication/CourseMarkdownTable.svelte` | V | — | — |
| `…/publication/CourseReferenceDocument.svelte` | V | Button 49 ·, Button 62 VFSC, summary 75 V | details 74 · |
| `…/publication/CourseSearch.svelte` | IV | a 66 · | — |
| `…/publication/CourseWorkshops.svelte` | IV | Input 128 IVFSTMK, NativeSelect 142 VTM, Button 180 VFSC, Button 211 V, Button 221 V, Button 246 VF, Button 268 IVFSK, Button 297 IVFSK | — |
| `…/publication/ModuleCourseContent.svelte` | IV | Button 217 VFSC, a 232 IVFSK, Button 246 IVFSK, Button 262 V, Button 302 ·, summary 364 IVFSCK, Button 401 ·, summary 454 V, summary 473 V, Button 482 V, Button 558 ·, Tabs.Trigger 582 V, Tabs.Trigger 583 VFK, Button 672 VFSC, AlertDialog.Cancel 743 V, AlertDialog.Action 744 VFSC | details 363 ·, details 453 ·, details 472 ·, Tabs 580 VFK, Sheet 649 VFSCKD, AlertDialog 733 · |
| `…/publication/PublicCourse.svelte` | IV modifié | Button 383 IVFSK, Button 409 IVFSCK, Button 419 VFSC, Button 459 ·, summary 473 ·, Button 479 ·, Sheet.Trigger 492 IVFSK, Button 494 IVFSK, Button 519 VFK, Tabs.Trigger 548 IVFSCK | details 472 ·, Sheet 491 IVFSK, Tabs 538 IVFSCTMKD |
| `…/publication/PublicHeader.svelte` | IV | a 24 IVFSCK, a 32 IVFSK | — |
| `…/publication/PublicUnavailable.svelte` | IV | — | — |
| `…/publication/PublicationPreparationReview.svelte` | IV | a 98 IVFSCK, Sheet.Trigger 143 IVFSCK, Button 145 IVFSCK, summary 171 · | Sheet 142 IVFSCK, details 170 · |
| `…/publication/PublicationReview.svelte` | IV | Button 432 IVFSCK, Button 443 IVFSCK, a 461 IVFSCK, Button 530 VFSC, Button 545 ·, NativeSelect 578 ·, Button 601 ·, a 613 IVFSK, Button 670 IVFSK, DropdownMenu.Trigger 680 IVFSK, Button 682 IVFSK, DropdownMenu.Item 702 VFK, DropdownMenu.Item 708 VFK, Sheet.Trigger 736 IVFSCK, Button 738 IVFSCK, Button 782 ·, summary 799 ·, Sheet.Trigger 808 IVFSK, Button 810 IVFSK, Button 854 IVFSCK, AlertDialog.Cancel 930 VFSC, AlertDialog.Action 930 VFSC | DropdownMenu 679 IVFSK, Sheet 735 IVFSCK, details 798 ·, Sheet 807 IVFSK, AlertDialog 920 · |
| `…/quizzes/QuizAdmissionCards.svelte` | IV modifié | DialogPrimitive.Trigger 72 IVFSCK, Button 88 ·, Button 98 IVFK, DialogPrimitive.Close 122 IVFSCK, Button 124 IVFSCK | Dialog 65 IVFSCK |
| `…/quizzes/QuizCourseRooms.svelte` | IV | Button 100 IVFSK, Button 135 V | — |
| `…/quizzes/QuizDraftEditor.svelte` | IV | Button 509 IVFSK, Button 520 IVFSCK, Button 525 IV, Button 580 ·, Button 596 IVFSC, Button 602 IVFSC, button 628 IVFSCK, NativeSelect 645 IVFSK, Button 658 IVFSK, Button 686 IVFSCK, Button 690 IV, Button 698 IVFSK, InputGroup.Input 739 IVFSTMK, Button 753 IVFSCK, Button 763 IVFSCK, NativeSelect 785 IVFSK, NativeSelect 801 IVFSK, Button 819 IVFSK, Button 826 IVFSCK, NativeSelect 843 VFK, Button 886 V, Button 894 VF, Checkbox 912 VF, Button 953 VF, Button 961 VF, AlertDialog.Cancel 982 VFSC, AlertDialog.Action 982 VFSC, Button 996 V, Button 1002 V, summary 1031 IVFCK, input 1035 IVFSCTM, Button 1051 IV, Button 1052 IVFSC | Sheet 714 ·, Sheet 833 ·, AlertDialog 969 ·, Dialog 1014 ·, details 1030 · |
| `…/quizzes/QuizDraftWorkspace.svelte` | IV modifié | Button 309 IVFSK, NativeSelect 320 ·, a 334 V, Button 344 ·, Button 358 ·, Button 372 ·, Tooltip.Trigger 425 IVFSCK, Button 427 IVFSCK, Button 445 IVFSCK †, Tooltip.Trigger 467 VFSCK, Button 468 VFSCK, Button 482 IVFSCK, Button 489 V, Button 495 V, Button 502 IVFSCK, AlertDialog.Cancel 557 IVFSCK, Button 557 IVFSCK | Tooltip 424 IVFSCK, Tooltip 466 VFSCK, AlertDialog 538 · |
| `…/quizzes/QuizEmailRoom.svelte` | IV | DialogPrimitive.Trigger 125 IVFSCK, Button 151 ·, input 171 VFSCTM, Button 215 ·, DialogPrimitive.Close 226 VFSCK, Button 228 VFSCK, Button 233 VFSC | Dialog 124 IVFSCK |
| `…/quizzes/QuizEmailSignupDialog.svelte` | IV modifié | DialogPrimitive.Trigger 46 IVFSCK, Input 85 VFTM, input 95 VFSCTMK, a 98 V, Button 103 VFSCK, a 112 VFCK | Dialog 45 IVFSCK |
| `…/quizzes/QuizLineBinding.svelte` | V | NativeSelect 138 VF, Button 153 V, Button 154 VFSC, Button 155 VFSC | Dialog 120 · |
| `…/quizzes/QuizPersonalReview.svelte` | V | Button 105 VFSCK | — |
| `…/quizzes/QuizRoomAccessAction.svelte` | IV | Tooltip.Trigger 10 IVFSCK, Button 12 IVFSCK | Tooltip 9 IVFSCK |
| `…/quizzes/QuizStudent.svelte` | IV | Button 505 IVFSK, Button 535 VFSC, Button 552 ·, Input 568 IVFSTMK, Button 597 IVFSCK, Button 613 ·, Button 634 VFSC, Button 664 VFSCK, Button 681 V, Button 688 VFSC, input 732 VFSCTM, Button 745 V, Button 760 VFSC, Button 767 VFSC, Button 771 VFSC, Button 793 VFSC, Button 817 VFSC, AlertDialog.Cancel 854 VFSC, AlertDialog.Action 854 VFSC | Sheet 800 ·, AlertDialog 833 · |
| `…/quizzes/QuizTeacherRoom.svelte` | IV modifié | a 522 IVFSCK, Button 533 IV, Button 590 V, Button 594 V, Popover.Trigger 611 IVFSK, Button 613 IVFSK, summary 631 ·, Input 642 IVFSTK, NativeSelect 645 IVFSTMK, button 667 IVFSCK, Checkbox 676 V, Button 731 IVFSCK, Button 783 ·, Button 795 VFSK, Button 801 VFSCK, Input 863 VFTM, Button 878 VFSC, Button 889 ·, Button 894 VFCK, Button 900 VFCK, Button 906 VFCK, AlertDialog.Cancel 960 VFSCK, AlertDialog.Action 960 VFSCK, Button 996 VFSC, Checkbox 1014 VFSC, Button 1034 VFSC, Button 1048 ·, Button 1053 ·, Button 1071 IVFSC, Button 1076 IVFSCK, Button 1080 VFSCK, Button 1082 · | Popover 610 IVFSK, details 630 ·, Sheet 754 ·, AlertDialog 917 ·, Sheet 975 · |
| `…/shared/BrandMark.svelte` | IV | — | — |
| `…/shared/CodeBlock.svelte` | IV | Button 58 VFSC | — |
| `…/shared/ContentCard.svelte` | · | a 55 ·, button 70 · | — |
| `…/shared/CopyLink.svelte` | IV | Button 37 IVFSK, Input 47 · | — |
| `…/shared/PageHead.svelte` | IV | — | — |
| `…/shared/SearchDialog.svelte` | IV modifié | Input 107 IVFSTMK | Dialog 90 · |
| `…/shared/SearchTrigger.svelte` | IV | Button 8 IVFSCK | — |
| `…/shared/SectionHeader.svelte` | IV | — | — |
| `…/shared/TeachingObject.svelte` | IV | — | — |
| `…/shared/WorkSurface.svelte` | IV | — | — |
| `…/teacher/AccountChangesGuard.svelte` | I | AlertDialog.Cancel 75 IFSC, AlertDialog.Action 76 IFSC | AlertDialog 62 · |
| `…/teacher/AccountWorkspace.svelte` | IV | Button 25 IVFSCK, Button 32 IVFSCK | — |
| `…/teacher/LessonCalendar.svelte` | IV | Calendar 67 IVFSCK, Tooltip.Trigger 91 VFK, a 135 ·, Button 158 VFSC | Tooltip 83 VFK |
| `…/teacher/ModuleLibrary.svelte` | IV modifié | Button 62 IVFSK, NativeSelect 71 IVFSK, Input 82 IVFSTMK, NativeSelect 90 IVFSK, button 102 IVFSK, button 103 IVFSK, a 123 V, Button 144 IVFSK, Button 147 IVFSK, Button 150 IVFSK, Button 169 VFCK †, Button 170 · | — |
| `…/teacher/TeacherHeader.svelte` | IV | Button 48 IVFSK, Sidebar.Trigger 72 IVFSCK | — |
| `…/teacher/TeacherHome.svelte` | IV | Button 43 IVFSK, Button 67 V, Button 70 V, Button 86 IVFSK, summary 100 IVFSCK, Button 109 IVFSK, a 115 IVFSK, Button 128 IVFSK, a 134 IVFSK, a 146 · | details 94 · |
| `…/teacher/TeacherNavigation.svelte` | IV modifié | a 117 IVFSK, Sidebar.MenuButton 133 IVFSCK, a 134 IVFSCK, DropdownMenu.Trigger 155 IVFSK, Sidebar.MenuButton 156 IVFSK, DropdownMenu.Item 184 IVFSK †, a 186 IVFSK, DropdownMenu.Item 194 IVS †, a 196 IVS, DropdownMenu.Item 207 IVFK † | DropdownMenu 154 IVFSK |
| `…/teacher/ThemeSwitcher.svelte` | IV modifié | DropdownMenu.Trigger 45 IVFSK, DropdownMenu.RadioItem 58 IVFK †, DropdownMenu.RadioItem 73 IVFCK † | DropdownMenu 44 IVFSK |
| `…/teacher/WorkspaceCommands.svelte` | IV modifié | a 109 V, Button 112 VFCK, a 121 V, a 136 IVFSK | — |
| `…/teaching/ClassDetailsDialog.svelte` | IV | Input 178 IVFSTMK, Button 214 IVFSK, Button 215 IVFSCK, AlertDialog.Cancel 230 VFSCK, AlertDialog.Action 230 VFSCK | Dialog 140 ·, AlertDialog 223 · |
| `…/teaching/ClassModuleDialog.svelte` | IV | NativeSelect 154 IVFSTMK, Button 192 IVFSK, Button 193 IVFSCK, Button 205 ·, Button 206 ·, AlertDialog.Cancel 223 VFSCK, AlertDialog.Action 223 VFSCK | Dialog 117 ·, AlertDialog 216 · |
| `…/teaching/ClassMutationFeedback.svelte` | IV | Button 62 IVFSC, AlertDialog.Cancel 86 IV, AlertDialog.Action 87 IVFSC | AlertDialog 70 · |
| `…/teaching/ClassRoster.svelte` | IV modifié | Button 503 ·, Button 510 IVFSCK, Button 513 IVFSCK, Input 520 IVFSTMK, Button 534 VFCK †, Button 583 IVFSCK, Button 593 VFSC, Button 604 IVFSCK, Textarea 703 IVFSTMK, Input 737 IVFSK, Input 761 IVFSTMK, select 794 VFTM, Checkbox 856 VFSC, Button 884 IVFSCK, Button 887 IVFSCK, AlertDialog.Cancel 933 IVFSK, AlertDialog.Action 934 IVFSCK | Dialog 634 I, AlertDialog 907 · |
| `…/teaching/ClassesWorkspace.svelte` | IV modifié | Button 100 IVFSCK †, Button 104 IVFSK, a 113 IVFSK †, NativeSelect 138 IVFSK, Button 161 ·, Button 175 IVFSCK †, Button 185 IVFSK, Button 185 IVFSK, a 204 IVFSK, Button 230 IVFSCK †, Button 250 VFCK † | — |
| `…/teaching/CourseReaderEditor.svelte` | IV | Button 135 ·, Button 141 IV | — |
| `…/teaching/EditorFields.svelte` | IV | Button 98 IVFSK, NativeSelect 112 IVFSTMK, Textarea 128 IVFSTMK, Input 148 IVFSTMK | — |
| `…/teaching/LinkEditor.svelte` | IV | Button 113 IVFSK, Button 157 IVFSK | — |
| `…/teaching/ModuleDraftEditor.svelte` | IV | Button 795 IVFSCK, Button 836 IVFSK, Button 895 VFSC, Button 955 VFCK, summary 969 VFCK, input 974 VFSCTM, Button 990 VFSC, Button 999 V, summary 1031 ·, Button 1042 IVFSCK, Button 1076 IVFSK, Button 1101 IVFSK, AlertDialog.Cancel 1137 VFSC, AlertDialog.Action 1138 V | details 968 ·, details 1030 ·, Tabs 1056 IVFSCTMKD, AlertDialog 1126 · |
| `…/teaching/ModuleEditor.svelte` | IV | — | — |
| `…/teaching/ModuleInformation.svelte` | IV | — | — |
| `…/teaching/ModulePageNavigation.svelte` | IV | a 115 IVFSCK, Sheet.Trigger 126 IVFSK, Button 128 IVFSK, Button 147 VFK | Sheet 125 IVFSK |
| `…/teaching/ModulePreparation.svelte` | IV | summary 25 IVFSCK | details 24 · |
| `…/teaching/ModuleTaskNavigation.svelte` | IV | Tabs.Trigger 27 IVFSCK, NativeSelect 37 IVFSK | — |
| `…/teaching/PlanningEditor.svelte` | IV | a 131 ·, a 151 ·, Button 173 V, Button 195 IVS, Button 255 IVFSCK, Button 279 V | — |
| `…/teaching/QuizEmailClass.svelte` | IV | summary 39 IVFSCK, Button 44 IVFSC, select 50 V, select 59 V, Button 76 V | details 38 · |
| `…/teaching/ReferenceDocumentsEditor.svelte` | IV | Button 78 V, Button 87 IVFSCK | — |
| `…/teaching/StudentContentEditor.svelte` | IV | NativeSelect 126 ·, NativeSelect 149 ·, Button 221 ·, Button 226 IVFSK | — |
| `…/teaching/StudentDossiersEditor.svelte` | IV | Button 78 ·, NativeSelect 92 IVFSK, Button 106 IV | — |
| `…/teaching/StudentResourceChoices.svelte` | IV | Checkbox 37 IVFSK | — |
| `…/teaching/TeacherWorkspace.svelte` | IV modifié | a 58 IVFSK | — |
| `…/ui/alert-dialog/alert-dialog-action.svelte` | IV | — | — |
| `…/ui/alert-dialog/alert-dialog-cancel.svelte` | IV | — | — |
| `…/ui/alert-dialog/alert-dialog-content.svelte` | IV modifié | — | — |
| `…/ui/alert-dialog/alert-dialog-description.svelte` | IV | — | — |
| `…/ui/alert-dialog/alert-dialog-footer.svelte` | IV | — | — |
| `…/ui/alert-dialog/alert-dialog-header.svelte` | IV | — | — |
| `…/ui/alert-dialog/alert-dialog-overlay.svelte` | IV | — | — |
| `…/ui/alert-dialog/alert-dialog-portal.svelte` | · | — | — |
| `…/ui/alert-dialog/alert-dialog-title.svelte` | IV | — | — |
| `…/ui/alert-dialog/alert-dialog.svelte` | · | — | — |
| `…/ui/alert/alert-description.svelte` | IV | — | — |
| `…/ui/alert/alert-title.svelte` | IV | — | — |
| `…/ui/alert/alert.svelte` | IV | — | — |
| `…/ui/avatar/avatar-fallback.svelte` | IV | — | — |
| `…/ui/avatar/avatar.svelte` | IV | — | — |
| `…/ui/badge/badge.svelte` | IV | — | — |
| `…/ui/button/button.svelte` | IV | — | — |
| `…/ui/calendar/calendar-caption.svelte` | · | — | — |
| `…/ui/calendar/calendar-cell.svelte` | IV | — | — |
| `…/ui/calendar/calendar-day.svelte` | · | — | — |
| `…/ui/calendar/calendar-grid-body.svelte` | IV | — | — |
| `…/ui/calendar/calendar-grid-head.svelte` | IV | — | — |
| `…/ui/calendar/calendar-grid-row.svelte` | IV | — | — |
| `…/ui/calendar/calendar-grid.svelte` | IV | — | — |
| `…/ui/calendar/calendar-head-cell.svelte` | IV | — | — |
| `…/ui/calendar/calendar-header.svelte` | IV | — | — |
| `…/ui/calendar/calendar-month-select.svelte` | · | — | — |
| `…/ui/calendar/calendar-month.svelte` | IV | — | — |
| `…/ui/calendar/calendar-months.svelte` | IV | — | — |
| `…/ui/calendar/calendar-nav.svelte` | IV | — | — |
| `…/ui/calendar/calendar-next-button.svelte` | IV | — | — |
| `…/ui/calendar/calendar-prev-button.svelte` | IV | — | — |
| `…/ui/calendar/calendar-year-select.svelte` | · | — | — |
| `…/ui/calendar/calendar.svelte` | IV | — | — |
| `…/ui/card/card-description.svelte` | · | — | — |
| `…/ui/card/card-footer.svelte` | · | — | — |
| `…/ui/card/card-header.svelte` | · | — | — |
| `…/ui/card/card-title.svelte` | · | — | — |
| `…/ui/card/card.svelte` | IV | — | — |
| `…/ui/checkbox/checkbox.svelte` | IV | — | — |
| `…/ui/dialog/dialog-content.svelte` | IV modifié | — | — |
| `…/ui/dialog/dialog-description.svelte` | IV | — | — |
| `…/ui/dialog/dialog-footer.svelte` | IV | — | — |
| `…/ui/dialog/dialog-header.svelte` | IV | — | — |
| `…/ui/dialog/dialog-overlay.svelte` | IV | — | — |
| `…/ui/dialog/dialog-portal.svelte` | · | — | — |
| `…/ui/dialog/dialog-title.svelte` | IV | — | — |
| `…/ui/dialog/dialog.svelte` | IV | — | — |
| `…/ui/dropdown-menu/dropdown-menu-content.svelte` | IV modifié | — | — |
| `…/ui/dropdown-menu/dropdown-menu-group.svelte` | IV | — | — |
| `…/ui/dropdown-menu/dropdown-menu-item.svelte` | IV | — | — |
| `…/ui/dropdown-menu/dropdown-menu-label.svelte` | IV | — | — |
| `…/ui/dropdown-menu/dropdown-menu-portal.svelte` | · | — | — |
| `…/ui/dropdown-menu/dropdown-menu-radio-group.svelte` | IV | — | — |
| `…/ui/dropdown-menu/dropdown-menu-radio-item.svelte` | IV | — | — |
| `…/ui/dropdown-menu/dropdown-menu-separator.svelte` | IV | — | — |
| `…/ui/dropdown-menu/dropdown-menu-trigger.svelte` | IV | — | — |
| `…/ui/dropdown-menu/dropdown-menu.svelte` | IV | — | — |
| `…/ui/empty/empty-content.svelte` | IV | — | — |
| `…/ui/empty/empty-description.svelte` | IV | — | — |
| `…/ui/empty/empty-header.svelte` | IV | — | — |
| `…/ui/empty/empty-media.svelte` | IV | — | — |
| `…/ui/empty/empty-title.svelte` | IV | — | — |
| `…/ui/empty/empty.svelte` | IV | — | — |
| `…/ui/field/field-description.svelte` | V | — | — |
| `…/ui/field/field-group.svelte` | IV | — | — |
| `…/ui/field/field-label.svelte` | IV | — | — |
| `…/ui/field/field-legend.svelte` | V | — | — |
| `…/ui/field/field-set.svelte` | V | — | — |
| `…/ui/field/field.svelte` | IV | — | — |
| `…/ui/form/form-button.svelte` | IV | — | — |
| `…/ui/form/form-description.svelte` | IV | — | — |
| `…/ui/form/form-element-field.svelte` | IV | — | — |
| `…/ui/form/form-field-errors.svelte` | IV | — | — |
| `…/ui/form/form-field.svelte` | IV | — | — |
| `…/ui/form/form-fieldset.svelte` | IV modifié | — | — |
| `…/ui/form/form-label.svelte` | IV | — | — |
| `…/ui/form/form-legend.svelte` | IV | — | — |
| `…/ui/input-group/input-group-addon.svelte` | IV | — | — |
| `…/ui/input-group/input-group-input.svelte` | IV | — | — |
| `…/ui/input-group/input-group.svelte` | IV | — | — |
| `…/ui/input/input.svelte` | IV | — | — |
| `…/ui/label/label.svelte` | IV | — | — |
| `…/ui/native-select/native-select-option.svelte` | IV | — | — |
| `…/ui/native-select/native-select.svelte` | IV | — | — |
| `…/ui/separator/separator.svelte` | IV | — | — |
| `…/ui/sheet/sheet-close.svelte` | V | — | — |
| `…/ui/sheet/sheet-content.svelte` | IV modifié | — | — |
| `…/ui/sheet/sheet-description.svelte` | IV | — | — |
| `…/ui/sheet/sheet-footer.svelte` | V | — | — |
| `…/ui/sheet/sheet-header.svelte` | IV modifié | — | — |
| `…/ui/sheet/sheet-overlay.svelte` | IV | — | — |
| `…/ui/sheet/sheet-portal.svelte` | V | — | — |
| `…/ui/sheet/sheet-title.svelte` | IV | — | — |
| `…/ui/sheet/sheet-trigger.svelte` | IV | — | — |
| `…/ui/sheet/sheet.svelte` | IV | — | — |
| `…/ui/sidebar/sidebar-content.svelte` | IV | — | — |
| `…/ui/sidebar/sidebar-footer.svelte` | IV | — | — |
| `…/ui/sidebar/sidebar-group-content.svelte` | · | — | — |
| `…/ui/sidebar/sidebar-group.svelte` | IV | — | — |
| `…/ui/sidebar/sidebar-header.svelte` | IV | — | — |
| `…/ui/sidebar/sidebar-inset.svelte` | IV | — | — |
| `…/ui/sidebar/sidebar-menu-button.svelte` | IV | — | — |
| `…/ui/sidebar/sidebar-menu-item.svelte` | IV | — | — |
| `…/ui/sidebar/sidebar-menu-sub-button.svelte` | · | — | — |
| `…/ui/sidebar/sidebar-menu-sub-item.svelte` | · | — | — |
| `…/ui/sidebar/sidebar-menu-sub.svelte` | · | — | — |
| `…/ui/sidebar/sidebar-menu.svelte` | IV | — | — |
| `…/ui/sidebar/sidebar-provider.svelte` | IV | — | — |
| `…/ui/sidebar/sidebar-trigger.svelte` | IV | — | — |
| `…/ui/sidebar/sidebar.svelte` | IV | — | — |
| `…/ui/skeleton/skeleton.svelte` | IV | — | — |
| `…/ui/spinner/spinner.svelte` | · | — | — |
| `…/ui/table/table-body.svelte` | IV | — | — |
| `…/ui/table/table-caption.svelte` | IV | — | — |
| `…/ui/table/table-cell.svelte` | IV | — | — |
| `…/ui/table/table-head.svelte` | IV | — | — |
| `…/ui/table/table-header.svelte` | IV | — | — |
| `…/ui/table/table-row.svelte` | IV | — | — |
| `…/ui/table/table.svelte` | IV | — | — |
| `…/ui/tabs/tabs-content.svelte` | IV | — | — |
| `…/ui/tabs/tabs-list.svelte` | IV | — | — |
| `…/ui/tabs/tabs-trigger.svelte` | IV | — | — |
| `…/ui/tabs/tabs.svelte` | IV | — | — |
| `…/ui/textarea/textarea.svelte` | IV | — | — |
| `…/ui/toggle-group/toggle-group-item.svelte` | IV | — | — |
| `…/ui/toggle-group/toggle-group.svelte` | IV | — | — |
| `…/ui/toggle/toggle.svelte` | · | — | — |
| `…/ui/tooltip/tooltip-content.svelte` | IV modifié | — | — |
| `…/ui/tooltip/tooltip-portal.svelte` | · | — | — |
| `…/ui/tooltip/tooltip-provider.svelte` | IV | — | — |
| `…/ui/tooltip/tooltip-trigger.svelte` | IV | — | — |
| `…/ui/tooltip/tooltip.svelte` | IV | — | — |
| `routes/+error.svelte` | IV | — | — |
| `routes/+layout.svelte` | IV | — | — |
| `routes/+page.svelte` | IV | — | — |
| `routes/activation/+page.svelte` | IV | — | — |
| `routes/autoriser/+page.svelte` | IV | — | — |
| `routes/classes/+error.svelte` | IV | — | — |
| `routes/classes/[classId]/+page.svelte` | IV modifié | Input 56 IVFSTMK, Button 79 IVFSCK, a 86 IVFSCK † | — |
| `routes/conditions-utilisation/+page.svelte` | IV | a 47 IVFSK, a 67 IVFSK, a 86 IVFSK, a 88 IVFSK | — |
| `routes/confidentialite/+page.svelte` | IV | a 137 IVFSK, a 332 IVFSK, a 339 IVFSK, a 342 IVFSK, a 372 IVFSK, a 374 IVFK, a 416 IVFSK, a 425 IVFSK | — |
| `routes/connexion/+page.svelte` | IV | — | — |
| `routes/connexion/application/+page.svelte` | IV | Button 66 VFSCK | — |
| `routes/enseignant/+error.svelte` | IV | — | — |
| `routes/enseignant/+layout.svelte` | IV | — | — |
| `routes/enseignant/applications/+page.svelte` | IV | — | — |
| `routes/enseignant/classes/+page.svelte` | IV | — | — |
| `routes/enseignant/classes/annees/+page.svelte` | IV | — | — |
| `routes/enseignant/compte/+page.svelte` | IV | Button 130 IVFSCK, Button 131 IVFSCK, Input 159 IVFSTMK | — |
| `routes/enseignant/modules/+page.svelte` | IV | — | — |
| `routes/enseignant/modules/[moduleId]/+page.svelte` | IV | — | — |
| `routes/enseignant/modules/[moduleId]/atelier/+page.svelte` | IV modifié | Button 195 IVFSK, a 203 IVFSK, NativeSelect 218 IVFSK, Input 236 IVFSTK, Button 247 IVFSK, Button 269 ·, Button 282 ·, Button 313 ·, a 321 IVFSK, a 328 ·, a 338 ·, a 341 ·, a 346 IVFSK, a 350 IVFSK, a 361 IVFSK, a 366 IVFSK, a 378 IVFSK | — |
| `routes/enseignant/modules/[moduleId]/bareme/+page.svelte` | IV | — | — |
| `routes/enseignant/modules/[moduleId]/publication/+page.svelte` | IV | — | — |
| `routes/enseignant/modules/[moduleId]/quiz/+page.svelte` | IV | — | — |
| `routes/enseignant/modules/nouveau/+page.svelte` | IV | — | — |
| `routes/enseignant/notation/+page.svelte` | IV | — | — |
| `routes/enseignant/notation/[contextId]/[studentId]/+page.svelte` | IV | — | — |
| `routes/enseignant/notation/[contextId]/soutenance/[assessmentId]/+page.svelte` | IV | — | — |
| `routes/enseignant/propositions/+page.svelte` | IV | — | — |
| `routes/enseignant/quiz/+page.svelte` | IV modifié | Button 79 IVFSCK, Input 84 IVFSTMK †, Tabs.Trigger 94 IVFSCK, Tabs.Trigger 94 IVFSCK, Tabs.Trigger 94 IVFSCK, NativeSelect 99 IVFSTMK, Button 134 IVFSK, Button 141 IVFSCK, Button 147 IVFSCK †, Button 152 IVFSK †, Button 172 V, Button 175 VFCK †, Button nouveau VFSCK †, Button 243 VFSC, Button 246 VFSK, NativeSelect 259 IVFSK, Button 266 IVFSK, Button 266 IVFSK | Tabs 91 IVFSCTMK, Dialog 205 V, Dialog 249 VS |
| `routes/enseignant/quiz/[runId]/+page.svelte` | IV | — | — |
| `routes/enseignant/vue-etudiante/+page.svelte` | IV modifié | Button 22 IVFSK, Button 36 IVFSCK, a 54 IVFSK, Button 83 · | — |
| `routes/mentions-legales/+page.svelte` | IV | a 39 IVFSK, a 66 IVFSK, a 71 IVFSK, a 84 IVFSK, a 91 IVFSK, a 94 IVFK, a 97 IVFSK | — |
| `routes/modules/+error.svelte` | IV | — | — |
| `routes/modules/[contextId]/+page.svelte` | IV | — | — |
| `routes/modules/[contextId]/quiz/[runId]/+page.svelte` | IV | — | — |
| `routes/notifications/[action]/+page.svelte` | IV modifié | a 49 ·, Button 64 VFSCK, a 70 IVFSK | — |

### Autres routes

Les 50 points d’entrée de serveur suivants ont été séparés des pages. Ils servent notamment les fichiers, échanges de quiz, autorisations, redirections et réponses techniques. Aucune opération de production.

- `/.well-known/campus-readiness`
- `/.well-known/oauth-authorization-server/api/auth`
- `/.well-known/oauth-protected-resource/mcp`
- `/api/activation`
- `/api/agent/classes`
- `/api/agent/context`
- `/api/agent/correction-context`
- `/api/agent/modules`
- `/api/agent/modules/[moduleId]`
- `/api/agent/proposals`
- `/api/agent/quizzes`
- `/api/agent/quizzes/[quizId]`
- `/api/agent/quizzes/context`
- `/api/agent/roster`
- `/api/auth/[...all]`
- `/api/enseignant/compte`
- `/api/enseignant/recherche`
- `/api/mcp/applications/revoke`
- `/api/mcp/consent`
- `/api/quizzes/[contextId]`
- `/api/quizzes/[contextId]/rooms/[runId]`
- `/api/session`
- `/api/teaching/calendar`
- `/api/teaching/classes`
- `/api/teaching/classes/[classId]`
- `/api/teaching/classes/[classId]/modules`
- `/api/teaching/classes/[classId]/quiz-email`
- `/api/teaching/classes/[classId]/students`
- `/api/teaching/classes/[classId]/students/[studentId]`
- `/api/teaching/contexts/[contextId]/export`
- `/api/teaching/contexts/[contextId]/students/[studentId]/assessments/[assessmentId]`
- `/api/teaching/contexts/[contextId]/students/[studentId]/comment`
- `/api/teaching/contexts/[contextId]/students/[studentId]/export`
- `/api/teaching/modules`
- `/api/teaching/modules/[moduleId]`
- `/api/teaching/modules/[moduleId]/publication`
- `/api/teaching/modules/[moduleId]/rubric`
- `/api/teaching/proposals/[proposalId]/decision`
- `/api/teaching/quiz-rooms/[runId]`
- `/api/teaching/quiz-rooms/[runId]/admissions`
- `/api/teaching/quiz-rooms/[runId]/candidates`
- `/api/teaching/quiz-rooms/[runId]/quiz-email`
- `/api/teaching/quizzes`
- `/api/teaching/quizzes/[quizId]`
- `/api/teaching/quizzes/[quizId]/rooms`
- `/api/teaching/years/[academicYear]`
- `/api/teaching/years/[academicYear]/contexts/[contextId]`
- `/api/teaching/years/[academicYear]/quiz-cleanup`
- `/api/webhooks/resend`
- `/mcp`
