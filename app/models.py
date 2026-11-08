"""Request/response schemas for the five entities the CRM uses.

These mirror the fields the frontend already works with (file, booking,
payment, task, history-entry) so the API is a drop-in replacement for the
in-artifact storage. All fields are optional-with-defaults on purpose —
the frontend writes partial documents, and the SQLite/Mongo backends are
schema-flexible, so validation here is intentionally permissive rather
than strict.
"""

from typing import Optional

from pydantic import BaseModel, ConfigDict, model_validator


class _Document(BaseModel):
    """Base for every stored entity. extra="allow" means a field the frontend adds
    later is stored and returned as-is rather than silently dropped by validation —
    the same schema-flexibility the SQLite/Mongo backends already give you."""

    model_config = ConfigDict(extra="allow")

    @model_validator(mode="before")
    @classmethod
    def _nulls_mean_missing(cls, data):
        # The web app writes an explicit null for "not set". Treat that as absent so the field's own
        # default applies, instead of rejecting the whole save over a null in a text field.
        if isinstance(data, dict):
            return {k: v for k, v in data.items() if v is not None}
        return data


class FileRecord(_Document):
    id: Optional[str] = None
    userId: Optional[str] = None
    fileNo: str = ""
    company: str = ""
    country: str = "egypt"  # "egypt" | "dubai"
    arrival: str = ""
    departure: str = ""
    pax: Optional[float] = None
    guestName: str = ""
    guestList: str = ""
    guestContact: str = ""
    companyPhone: str = ""
    companyEmail: str = ""
    hasTA: bool = False
    taName: str = ""
    handledBy: str = ""
    bookingType: str = "individual"  # "individual" | "group"
    groupStatus: Optional[str] = None  # "confirmed" | "pending"
    visa: bool = False
    intlFlight: bool = False
    arrFlightNo: str = ""
    arrFlightTime: str = ""
    depFlightNo: str = ""
    depFlightTime: str = ""
    contact: bool = False
    passports: Optional[bool] = None
    domestic: Optional[bool] = None
    finalFiles: Optional[bool] = None
    visaPassport: Optional[bool] = None
    visaPhoto: Optional[bool] = None
    visaBirthCert: Optional[bool] = None
    visaDeadline: str = ""
    visaDeadlineDone: Optional[bool] = None
    invoiceTotal: Optional[float] = None
    invoiceCurrency: str = ""
    cancelled: bool = False
    cancelledDate: str = ""
    remarks: str = ""
    updatedAt: Optional[int] = None


class BookingRecord(_Document):
    id: Optional[str] = None
    userId: Optional[str] = None
    fileId: str
    type: str = "hotel"  # "hotel" | "cruise" | "service"
    name: str = ""
    date: str = ""
    bookBy: str = ""
    payBy: str = ""
    total: float = 0
    paid: float = 0
    currency: str = ""
    temporary: bool = False
    confirmed: bool = False
    note: str = ""
    updatedAt: Optional[int] = None


class PaymentRecord(_Document):
    id: Optional[str] = None
    userId: Optional[str] = None
    fileId: str
    direction: str = "receive"  # "receive" | "pay"
    party: str = ""
    amount: float = 0
    currency: str = ""
    dueDate: str = ""
    status: str = "pending"  # "pending" | "paid"
    note: str = ""
    updatedAt: Optional[int] = None


class TaskRecord(_Document):
    id: Optional[str] = None
    userId: Optional[str] = None
    fileId: str
    title: str
    note: str = ""
    done: bool = False
    dueDate: str = ""
    updatedAt: Optional[int] = None


class HistoryRecord(_Document):
    id: Optional[str] = None
    userId: Optional[str] = None
    fileId: str
    text: str
    date: str = ""
    auto: bool = False
    updatedAt: Optional[int] = None
