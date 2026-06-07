import { useEffect } from 'react';

interface ContactFormModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ContactFormModal = ({ isOpen, onClose }: ContactFormModalProps) => {
  useEffect(() => {
    if (!isOpen) return;
    onClose();
    window.location.assign('/contato/formulario');
  }, [isOpen, onClose]);

  return null;
};

export default ContactFormModal;
