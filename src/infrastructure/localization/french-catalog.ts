/**
 * The French translation of every text task-service writes itself, selected by the `language` of
 * a request (`selectsFrench`). The contracts carry only the English strings; these are the
 * mockup's French copy. This file is the only place of the service with French user-facing text:
 * each module keeps its English text in its domain and reads the French one here through its own
 * localization adapter.
 */
export const FRENCH_CATALOG = {
  /** Name of the list created with every space ("First list"). */
  firstListName: 'Première liste',

  /** Suffix of a duplicated list, task or saved view (" (copy)"). */
  copySuffix: ' (copie)',

  /** Header cells and default labels of the list CSV export. */
  listExport: {
    headers: ['Identifiant', 'Nom', 'Statut', 'Priorité', 'Assignés', 'Échéance', 'Étiquettes'],
    statuses: {
      triage: 'À trier',
      backlog: 'À planifier',
      todo: 'À faire',
      progress: 'En cours',
      review: 'En revue',
      testing: 'En validation',
      waiting: 'En attente',
      blocked: 'Bloqué',
      done: 'Terminé',
      cancelled: 'Annulé',
    },
    priorities: {
      urgente: 'Urgente',
      haute: 'Haute',
      moyenne: 'Moyenne',
      basse: 'Basse',
    },
  },

  /** Content of each onboarding preset: space description, lists and example tasks. */
  onboardingPresets: {
    dev: {
      spaceDescription: 'Backlog, sprint et bugs, avec revue de code.',
      listNames: ['Backlog', 'Sprint 1', 'Bugs'],
      examples: {
        description: 'Tâche d’exemple du modèle « Développement logiciel ».',
        names: [
          'Définir le périmètre du premier sprint',
          'Configurer l’intégration continue',
          'Corriger le bug de connexion',
        ],
      },
    },
    mkt: {
      spaceDescription: 'Calendrier éditorial et campagnes.',
      listNames: ['Calendrier éditorial', 'Campagnes'],
      examples: {
        description: 'Tâche d’exemple du modèle « Marketing ».',
        names: [
          'Planifier les articles de décembre',
          'Préparer la campagne de rentrée',
          'Mettre à jour la page tarifs',
        ],
      },
    },
    agency: {
      spaceDescription: 'Un projet par client, demandes centralisées.',
      listNames: ['Projets clients', 'Demandes'],
      examples: {
        description: 'Tâche d’exemple du modèle « Agence et clients ».',
        names: [
          'Lancer le projet Studio Pixel',
          'Valider le devis Lumen',
          'Envoyer le compte rendu de réunion',
        ],
      },
    },
    blank: {
      spaceDescription: 'Une seule liste vide, à vous de jouer.',
      listNames: [],
    },
  },
} as const;
