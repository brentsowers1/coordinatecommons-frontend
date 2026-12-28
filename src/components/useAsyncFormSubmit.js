import React from 'react';

/**
 * Shares the async submission lifecycle used by the authentication forms.
 * Field state and validation remain with each form because their fields differ.
 *
 * @param {Object} options
 * @param {() => { valid: boolean, message?: string }} options.validate
 * @param {() => Promise<any> | any} options.onSubmit
 * @param {string | null} [options.errorMessage]
 */
export function useAsyncFormSubmit({ validate, onSubmit, errorMessage = null }) {
  const [validationMessage, setValidationMessage] = React.useState(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const isMountedRef = React.useRef(true);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleSubmit = React.useCallback(
    (event) => {
      event.preventDefault();

      const validation = validate();
      if (!validation.valid) {
        setValidationMessage(validation.message);
        return;
      }

      setValidationMessage(null);
      setIsSubmitting(true);

      const finish = () => {
        if (isMountedRef.current) {
          setIsSubmitting(false);
        }
      };
      Promise.resolve(onSubmit()).then(finish, finish);
    },
    [onSubmit, validate]
  );

  return {
    handleSubmit,
    isSubmitting,
    displayedMessage: validationMessage || errorMessage,
  };
}
