/** The account page's strings, passed from the server page as props (the
 * catalog-browser/player pattern — no client-side next-intl provider). */
export type AccountStrings = {
	signInPrompt: string;
	signInAction: string;
	signedInAs: string;
	favoritesTitle: string;
	favoritesEmpty: string;
	signOut: string;
	deleteTitle: string;
	deleteBody: string;
	/** The typed-confirmation label with the user's email baked in. */
	deleteConfirmLabel: string;
	deleteButton: string;
	deleting: string;
	deleteCancelFirst: string;
	deleteError: string;
};
