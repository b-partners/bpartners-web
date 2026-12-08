import ArchiveBulkAction from '@/common/components/ArchiveBulkAction';
import BPListActions from '@/common/components/BPListActions';
import { useInvoiceToolContext } from '@/common/store/invoice';
import { parseUrlParams } from '@/common/utils';
import { InvoiceStatus } from '@bpartners/typescript-client';
import { Box } from '@mui/material';
import { useEffect } from 'react';
import { List } from 'react-admin';
import { v4 as uuid } from 'uuid';
import ListComponent from '../../common/components/ListComponent';
import Pagination, { pageSize } from '../../common/components/Pagination';
import {
  EmptyInvoiceList,
  InvoiceCreationButton,
  InvoiceExportButton,
  InvoiceGridTable,
  InvoiceRelaunchHistoryModal,
  InvoiceRelaunchHistoryShowModal,
  InvoiceRelaunchModal,
  InvoiceSearchBar,
} from './components';
import FeedbackModal from './components/FeedbackModal';
import InvoiceSumsCards from './components/InvoiceSumsCards';
import { creditNoteInitialValue, invoiceInitialValue, viewScreenState } from './utils/utils';

const InvoiceList = props => {
  const { onStateChange, invoiceTypes, actions, emptyAction } = props;
  const {
    setView,
    modal: { isOpen },
  } = useInvoiceToolContext();

  const crupdateInvoice = selectedInvoice => onStateChange({ selectedInvoice, viewScreen: viewScreenState.EDITION });
  const viewPdf = (event, selectedInvoice) => {
    event.stopPropagation();
    onStateChange({ selectedInvoice, viewScreen: viewScreenState.PREVIEW });
  };

  const createInvoice = (status, creditNote = false) => {
    crupdateInvoice({ ...(creditNote ? creditNoteInitialValue : invoiceInitialValue), id: uuid(), status });
    setView('creation');
  };

  const { showCreateQuote } = parseUrlParams();
  useEffect(() => {
    if (showCreateQuote === 'true') {
      crupdateInvoice({ ...invoiceInitialValue, id: uuid(), status: InvoiceStatus.DRAFT });
      setView('creation');
    }
  }, [showCreateQuote]);

  return (
    <>
      <List
        sx={{
          '& .RaBulkActionsToolbar-toolbar': { display: 'none' },
        }}
        exporter={false}
        resource='invoices'
        filter={{ invoiceTypes }}
        component={ListComponent}
        empty={<EmptyInvoiceList actions={emptyAction} createInvoice={createInvoice} />}
        pagination={<Pagination />}
        perPage={pageSize}
        actions={
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, width: '100%' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
              <InvoiceSearchBar />
              <InvoiceExportButton />
            </Box>
            <InvoiceSumsCards />
            <BPListActions
              hasCreate={false}
              hasExport={false}
              buttons={
                <>
                  <ArchiveBulkAction source='title' statusName='archiveStatus' />
                  {actions}
                  <InvoiceCreationButton createInvoice={createInvoice} />
                </>
              }
            />
          </Box>
        }
      >
        <InvoiceGridTable crupdateInvoice={crupdateInvoice} viewPdf={viewPdf} />
      </List>
      {isOpen && (
        <>
          <FeedbackModal />
          <InvoiceRelaunchModal />
          <InvoiceRelaunchHistoryModal />
          <InvoiceRelaunchHistoryShowModal />
        </>
      )}
    </>
  );
};

export default InvoiceList;
