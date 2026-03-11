function generateLeadQuestion(nextField, lead) {
  const stepIndex = FIELD_ORDER.indexOf(nextField) + 1;
  const totalSteps = FIELD_ORDER.length;

  const prefix = `Step ${stepIndex} of ${totalSteps}: `;

  switch (nextField) {

    case "projectDetails":
      return prefix + "What kind of website or project are you looking to build?";

    case "company":
      return prefix + "What business or company is this for?";

    case "estimatedBudget":
      return prefix + "Do you have a rough budget in mind for the project?";

    case "timeline":
      return prefix + "When would you ideally like the project completed?";

    case "name":
      return prefix + "Great! What is your name?";

    case "email":
      return prefix + "What is the best email address to contact you?";

    case "phone":
      return prefix + "What phone number is best for project communication?";
  }
}