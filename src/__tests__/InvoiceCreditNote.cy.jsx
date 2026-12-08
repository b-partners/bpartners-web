import { InvoicePaymentTypeEnum, InvoiceStatus } from '@bpartners/typescript-client';
import specTitle from 'cypress-sonarqube-reporter/specTitle';

import App from '@/App';

import { accountHolders1, accounts1 } from './mocks/responses/account-api';
import { customers1 } from './mocks/responses/customer-api';
import { invoiceRelaunch1 } from './mocks/responses/invoice-relaunch-api';
import { createInvoices, getInvoices } from './mocks/responses/invoices-api';
import { products, resetProducts } from './mocks/responses/product-api';
import { whoami1 } from './mocks/responses/security-api';

describe(specTitle('Credit note creation'), () => {
  beforeEach(() => {
    resetProducts();

    cy.cognitoLogin();

    cy.intercept('GET', `/users/${whoami1.user.id}/accounts`, accounts1).as('getAccount1');
    cy.intercept('GET', `/users/${whoami1.user.id}/accounts/${accounts1[0].id}/accountHolders`, accountHolders1).as('getAccountHolder1');
    cy.intercept('GET', `/users/${whoami1.user.id}/legalFiles`, []).as('legalFiles');
    cy.intercept('GET', `/accounts/mock-account-id1/invoiceRelaunch`, invoiceRelaunch1).as('getInvoiceRelaunch1');
    cy.intercept('GET', '/accounts/mock-account-id1/customers**', customers1).as('getCustomers');
    cy.intercept('GET', `/accounts/${accounts1[0].id}/products**`, products).as('getProducts');
    cy.intercept('GET', `/accounts/${accounts1[0].id}/invoices**`, req => {
      const { pageSize, statusList = '', page } = req.query;
      req.reply(
        getInvoices(
          page - 1,
          pageSize,
          (statusList || '').split(',').map(status => InvoiceStatus[status])
        )
      );
    });
    cy.intercept('PUT', `/accounts/${accounts1[0].id}/invoices/*`, createInvoices(1)[0]).as('crupdate1');
    cy.fixture('testInvoice.pdf', 'binary').then(document => {
      cy.intercept('GET', `/accounts/mock-account-id1/files/*/raw?accessToken=accessToken1&fileType=INVOICE`, document);
    });
  });

  const openCreditNoteForm = () => {
    cy.mount(<App />);
    cy.get('[name="invoice"]').click();
    cy.get('[data-testid="open-popover"]').click();
    cy.get("[name='create-credit-note']").click();
  };

  it('should open the form with credit note defaults and no instalment option', () => {
    openCreditNoteForm();

    cy.get('form input[name="title"]').should('have.value', 'Nouvel avoir');
    cy.get('[data-testid="credit-note-checkbox-id"] input').should('be.checked');
    cy.get('[data-testid="payment-regulation-checkbox-id"]').should('not.exist');
    cy.contains('Acompte').should('not.exist');
  });

  it('should not offer the credit note checkbox on a draft', () => {
    cy.mount(<App />);
    cy.get('[name="invoice"]').click();
    cy.get('[data-testid="open-popover"]').click();
    cy.get("[name='create-draft-invoice']").click();

    cy.get('[data-testid="payment-regulation-checkbox-id"]');
    cy.get('[data-testid="credit-note-checkbox-id"]').should('not.exist');
  });

  it('should turn a confirmed invoice into a credit note with the checkbox', () => {
    cy.mount(<App />);
    cy.get('[name="invoice"]').click();
    cy.get('[data-testid="open-popover"]').click();
    cy.get("[name='create-confirmed-invoice']").click();

    cy.get('[data-testid="autocomplete-backend-for-customer"] input').type('lastName-0');
    cy.contains('lastName-2 firstName-2').click();

    cy.get('[data-testid="invoice-Produits-accordion"]').click();
    cy.get('#invoice-product-selection-button-id').click();
    cy.get('[data-testid="autocomplete-backend-for-invoice-product"] input').type('description');
    cy.contains('description 0').click();
    cy.contains('X 10,00 € (HT)');

    cy.intercept('PUT', `/accounts/${accounts1[0].id}/invoices/*`, req => {
      req.reply({ ...req.body, updatedAt: new Date() });
    }).as('crupdate');

    cy.get('[data-testid="credit-note-checkbox-id"] input').check();
    cy.get('[data-testid="payment-regulation-checkbox-id"]').should('not.exist');
    cy.contains('X -10,00 € (HT)');
    cy.wait('@crupdate')
      .its('request.body')
      .should(body => {
        expect(body.creditNote).to.eq(true);
        expect(body.paymentType).to.eq(InvoicePaymentTypeEnum.CASH);
      });

    cy.get('[data-testid="credit-note-checkbox-id"] input').uncheck();
    cy.contains('X 10,00 € (HT)');
    cy.get('[data-testid="payment-regulation-checkbox-id"]');
  });

  it('should hide the credit note checkbox when paying in instalments', () => {
    cy.mount(<App />);
    cy.get('[name="invoice"]').click();
    cy.get('[data-testid="open-popover"]').click();
    cy.get("[name='create-confirmed-invoice']").click();

    cy.get('[data-testid="credit-note-checkbox-id"]');
    cy.get('[data-testid="payment-regulation-checkbox-id"]').click();
    cy.get('[data-testid="credit-note-checkbox-id"]').should('not.exist');
    cy.get('[data-testid="payment-regulation-checkbox-id"]').click();
    cy.get('[data-testid="credit-note-checkbox-id"]');
  });

  it('should display amounts as negative and send positive prices with a CASH payment type', () => {
    openCreditNoteForm();

    cy.get('[data-testid="autocomplete-backend-for-customer"] input').type('lastName-0');
    cy.contains('lastName-2 firstName-2').click();

    cy.get('[data-testid="invoice-Produits-accordion"]').click();
    cy.get('#invoice-product-selection-button-id').click();
    cy.get('[data-testid="autocomplete-backend-for-invoice-product"] input').type('description');
    cy.contains('description 0').click();

    cy.contains('-12,00 € (TTC)');
    cy.contains('TVA : -2,00 €');
    cy.contains('X -10,00 € (HT)');

    cy.intercept('PUT', `/accounts/${accounts1[0].id}/invoices/*`, req => {
      expect(req.body.creditNote).to.eq(true);
      expect(req.body.status).to.eq(InvoiceStatus.CONFIRMED);
      expect(req.body.paymentType).to.eq(InvoicePaymentTypeEnum.CASH);
      expect(req.body.paymentRegulations ?? null).to.eq(null);
      req.body.products.forEach(product => expect(product.unitPrice).to.be.greaterThan(0));
      req.reply({ ...req.body, updatedAt: new Date() });
    }).as('crupdateCreditNote');

    cy.get('.MuiCardActions-root input').clear().type(2);
    cy.wait('@crupdateCreditNote');

    cy.contains('-24,00 € (TTC)');
  });
});
